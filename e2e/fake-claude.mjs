// A server on this computer that plays the Claude API for the tests of the agent: it answers with the script the test gives and keeps every request. Nothing goes to the real service and nothing is paid for.
import http from "node:http";

export const text = words => ({ type: "text", text: words });
export const progress = words => ({ type: "thinking", thinking: words, signature: "sig-progress" });
export const tool = (id, name, input) => ({ type: "tool_use", id, name, input });

/** The events of one answer, in small pieces as the service sends them. */
function eventsOf(answer, model) {
  const { blocks, stop = blocks.some(block => block.type === "tool_use") ? "tool_use" : "end_turn", usage = {} } = answer;
  const events = [{ type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model, content: [], usage: { input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 1, ...usage } } }, { type: "ping" }];
  blocks.forEach((block, index) => {
    const start = block.type === "text" ? { type: "text", text: "" } : block.type === "thinking" ? { type: "thinking", thinking: "", signature: "" } : block.type === "tool_use" ? { ...block, input: {} } : block;
    events.push({ type: "content_block_start", index, content_block: start });
    const pieces = value => value.match(/[\s\S]{1,12}/g) ?? [];
    if (block.type === "text") for (const piece of pieces(block.text)) events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: piece } });
    if (block.type === "thinking") { for (const piece of pieces(block.thinking)) events.push({ type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: piece } }); events.push({ type: "content_block_delta", index, delta: { type: "signature_delta", signature: block.signature } }); }
    if (block.type === "tool_use") for (const piece of pieces(answer.rawInput ?? JSON.stringify(block.input))) events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: piece } });
    events.push({ type: "content_block_stop", index });
  });
  events.push({ type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: usage.output_tokens ?? 50 } }, { type: "message_stop" });
  return events;
}

/**
 * `answer(body, number)` gives the answer to a request: `{ blocks, stop?, usage?, hold? }` (`hold`: milliseconds between the first words and the rest), or `{ status, error }`.
 * Start the program with `TYPENOVA_E2E_CLAUDE_URL` set to `url`.
 */
export async function startFakeClaude(answer) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", part => { body += part; });
    request.on("end", async () => {
      if (request.url.startsWith("/v1/models")) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ data: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"].map(id => ({ id, display_name: id, max_input_tokens: 1000000 })) }));
        return;
      }
      const asked = JSON.parse(body);
      requests.push({ body: asked, headers: request.headers });
      const given = await answer(asked, requests.length);
      if (given.status) { response.writeHead(given.status, { "content-type": "application/json" }); response.end(JSON.stringify({ type: "error", error: given.error })); return; }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const events = eventsOf(given, asked.model);
      for (let index = 0; index < events.length; index++) {
        if (response.destroyed) return;
        response.write(`event: ${events[index].type}\ndata: ${JSON.stringify(events[index])}\n\n`);
        if (given.hold && index === 5) await new Promise(done => setTimeout(done, given.hold));
      }
      response.end();
    });
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }) };
}
