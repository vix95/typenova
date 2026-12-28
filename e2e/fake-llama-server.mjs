// Plays llama-server for the tests of the local models: it takes the same arguments, says "Loading model" for a moment as the real one does, then answers
// chat completions with a short stream that names the model it was started with. Each start writes its arguments as one line into FAKE_LLAMA_ARGS.
import fs from "node:fs";
import http from "node:http";

const args = process.argv.slice(2);
const value = name => args[args.indexOf(name) + 1];
if (process.env.FAKE_LLAMA_ARGS) fs.appendFileSync(process.env.FAKE_LLAMA_ARGS, JSON.stringify(args) + "\n");
const alias = value("-a"), began = Date.now();

const server = http.createServer((request, response) => {
  const loading = Date.now() - began < 700;
  if (request.url === "/health") {
    response.writeHead(loading ? 503 : 200, { "content-type": "application/json" });
    response.end(JSON.stringify(loading ? { error: { message: "Loading model", code: 503 } } : { status: "ok" }));
    return;
  }
  if (request.method === "POST" && request.url === "/v1/chat/completions") {
    let body = "";
    request.on("data", part => { body += part; });
    request.on("end", () => {
      const asked = JSON.parse(body);
      const chunk = delta => `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }], model: alias })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(chunk({ content: `Local answer from ${alias}` }));
      response.write(chunk({ content: ` with ${asked.tools?.length ?? 0} tools.` }));
      response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      response.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 12 } })}\n\n`);
      response.end("data: [DONE]\n\n");
    });
    return;
  }
  response.writeHead(404);
  response.end();
});
server.listen(Number(value("--port")), value("--host"));
