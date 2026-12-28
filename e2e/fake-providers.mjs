// Servers on this computer that play a service of chat completions (OpenAI, Ollama, LM Studio…) and Amazon Bedrock for the tests of the agent. They answer
// with the script the test gives and keep every request. Nothing goes to a real service.
import http from "node:http";
import zlib from "node:zlib";

async function listen(handle) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", part => { body += part; });
    request.on("end", () => {
      const kept = { method: request.method, url: request.url, headers: request.headers, body: body ? JSON.parse(body) : null };
      requests.push(kept);
      void handle(kept, response, requests);
    });
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return { base: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }) };
}

/** A part of an answer of chat completions. */
export const words = text => ({ content: text });
export const call = (id, name, input) => ({ tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(input) } }] });

/**
 * `answer(body, number)` gives the parts of the answer to the n-th chat request: `{ deltas, finish?, usage? }`. The models are `models`.
 * The address to give the program is `url` (it ends in /v1).
 */
export async function startFakeOpenAi(models, answer) {
  let chats = 0;
  const fake = await listen(async (request, response) => {
    if (request.method === "GET" && request.url.endsWith("/models")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ object: "list", data: models.map(id => ({ id, object: "model" })) }));
      return;
    }
    const given = await answer(request.body, ++chats);
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const delta of given.deltas) response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
    response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: given.finish ?? (given.deltas.some(delta => delta.tool_calls) ? "tool_calls" : "stop") }] })}\n\n`);
    response.write(`data: ${JSON.stringify({ choices: [], usage: given.usage ?? { prompt_tokens: 800, completion_tokens: 60 } })}\n\n`);
    response.end("data: [DONE]\n\n");
  });
  return { ...fake, url: `${fake.base}/v1`, chats: () => fake.requests.filter(request => request.method === "POST") };
}

/** A message of the binary stream of AWS (`application/vnd.amazon.eventstream`). */
function frame(headers, payload) {
  const head = Buffer.concat(Object.entries(headers).map(([name, value]) => {
    const nameBytes = Buffer.from(name), valueBytes = Buffer.from(value), size = Buffer.alloc(2);
    size.writeUInt16BE(valueBytes.length);
    return Buffer.concat([Buffer.from([nameBytes.length]), nameBytes, Buffer.from([7]), size, valueBytes]);
  }));
  const body = Buffer.from(JSON.stringify(payload));
  const prelude = Buffer.alloc(8);
  prelude.writeUInt32BE(16 + head.length + body.length, 0);
  prelude.writeUInt32BE(head.length, 4);
  const preludeCrc = Buffer.alloc(4);
  preludeCrc.writeUInt32BE(zlib.crc32(prelude));
  const message = Buffer.concat([prelude, preludeCrc, head, body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(message));
  return Buffer.concat([message, crc]);
}

export const bedrockEvent = (name, payload) => frame({ ":message-type": "event", ":event-type": name, ":content-type": "application/json" }, payload);

/** Bedrock: its lists of models and profiles, and ConverseStream answering with the events `answer(body, number)` gives. Start the program with `TYPENOVA_E2E_BEDROCK_URL` set to `base`. */
export async function startFakeBedrock(answer) {
  let asks = 0;
  return listen(async (request, response) => {
    if (request.method === "GET" && request.url.startsWith("/foundation-models")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ modelSummaries: [{ modelId: "meta.llama3-70b-instruct-v1:0", modelName: "Llama 3 70B Instruct", providerName: "Meta", inferenceTypesSupported: ["ON_DEMAND"], outputModalities: ["TEXT"], responseStreamingSupported: true, modelLifecycle: { status: "ACTIVE" } }] }));
      return;
    }
    if (request.method === "GET" && request.url.startsWith("/inference-profiles")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ inferenceProfileSummaries: [{ inferenceProfileId: "eu.anthropic.claude-sonnet-4-v1:0", inferenceProfileName: "EU Claude Sonnet 4", status: "ACTIVE" }] }));
      return;
    }
    const events = await answer(request.body, ++asks);
    response.writeHead(200, { "content-type": "application/vnd.amazon.eventstream" });
    for (const event of events) response.write(event);
    response.end();
  });
}
