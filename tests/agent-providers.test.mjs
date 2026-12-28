import test from "node:test";
import assert from "node:assert/strict";

const load = name => import(`../.test-build/agent/${name}.js`);

/** Feeds the events of a translated stream to the model of the answer, as the window does. */
async function answerOf(stream, pieces) {
  const s = await load("stream-model");
  const answer = s.newAnswer();
  for (const piece of pieces) for (const event of stream.push(piece)) s.addEvent(answer, event);
  for (const event of stream.end()) s.addEvent(answer, event);
  return { answer, s };
}

const anthropicBody = {
  model: "openai:gpt-5", max_tokens: 64000, stream: true, cache_control: { type: "ephemeral" },
  system: [{ type: "text", text: "Be careful.", cache_control: { type: "ephemeral" } }],
  tools: [{ name: "read_file", description: "Reads a file.", input_schema: { type: "object", properties: { path: { type: "string" } } } }, { type: "web_search_20250305", name: "web_search" }],
  messages: [
    { role: "user", content: [{ type: "text", text: "Read a.md" }] },
    { role: "assistant", content: [{ type: "thinking", thinking: "hm", signature: "x" }, { type: "text", text: "Reading." }, { type: "tool_use", id: "t1", name: "read_file", input: { path: "a.md" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "one" }, { type: "text", text: "and then?" }] },
  ],
  thinking: { type: "adaptive" }, output_config: { effort: "high" },
};

test("models of other services are named service:model, and only known services count", async () => {
  const p = await load("provider-list");
  assert.deepEqual(p.splitModel("claude-opus-5-5"), { provider: "anthropic", name: "claude-opus-5-5" });
  assert.deepEqual(p.splitModel("ollama:qwen3:8b"), { provider: "ollama", name: "qwen3:8b" });
  assert.deepEqual(p.splitModel("bedrock:us.anthropic.claude-sonnet-4-v1:0"), { provider: "bedrock", name: "us.anthropic.claude-sonnet-4-v1:0" });
  assert.deepEqual(p.splitModel("nobody:x"), { provider: "anthropic", name: "nobody:x" });
  assert.equal(p.joinModel("openrouter", "anthropic/claude-sonnet-4"), "openrouter:anthropic/claude-sonnet-4");
  assert.ok(p.validModelId("claude-sonnet-5-5") && p.validModelId("ollama:qwen3:8b"));
  assert.ok(!p.validModelId("gpt-5") && !p.validModelId("ollama:with space") && !p.validModelId("ollama:"));
});

test("the settings of the services are read safely, and a cloud service keeps its own address", async () => {
  const p = await load("provider-list");
  const fresh = p.parseSettings(null);
  assert.equal(fresh.anthropic.on, true);
  assert.equal(fresh.ollama.on, false);
  assert.equal(fresh.ollama.url, "http://localhost:11434/v1");
  const stored = p.parseSettings({ openai: { on: true, url: "http://evil.example" }, lmstudio: { on: true, url: "http://10.0.0.5:1234/v1/" }, custom: { url: "not an address" }, bedrock: { on: true, region: "EU", auth: "iam", profile: "work" } });
  assert.equal(stored.openai.url, "https://api.openai.com/v1");
  assert.equal(stored.lmstudio.url, "http://10.0.0.5:1234/v1");
  assert.equal(stored.custom.url, "");
  assert.deepEqual([stored.bedrock.region, stored.bedrock.auth, stored.bedrock.profile], ["us-east-1", "iam", "work"]);
  assert.deepEqual(p.secretNames("bedrock", "iam"), ["bedrock-access-key-id", "bedrock-secret-access-key"]);
  assert.deepEqual(p.secretNames("bedrock", "profile"), []);
  assert.deepEqual(p.secretNames("ollama"), []);
  const has = name => name === "groq-api-key";
  assert.equal(p.missing("groq", { ...fresh.groq, on: true }, has), null);
  assert.equal(p.missing("mistral", { ...fresh.mistral, on: true }, has), "key");
  assert.equal(p.missing("custom", { ...fresh.custom, on: true }, has), "url");
  assert.equal(p.missing("ollama", fresh.ollama, has), "off");
  assert.equal(p.endpointOf("bedrock", "m"), "POST /model/m/converse-stream");
});

test("a request becomes chat completions: the tools of the Claude service, the thoughts and the cache are left out", async () => {
  const w = await load("openai-wire");
  const body = w.chatBody(anthropicBody, { provider: "openai", model: "gpt-5", sampling: { temperature: .3, frequencyPenalty: .5 }, effort: "high" });
  assert.equal(body.model, "gpt-5");
  assert.deepEqual(body.messages[0], { role: "system", content: "Be careful." });
  assert.deepEqual(body.messages[1], { role: "user", content: "Read a.md" });
  assert.deepEqual(body.messages[2], { role: "assistant", content: "Reading.", tool_calls: [{ id: "t1", type: "function", function: { name: "read_file", arguments: "{\"path\":\"a.md\"}" } }] });
  assert.deepEqual(body.messages[3], { role: "tool", tool_call_id: "t1", content: "one" });
  assert.deepEqual(body.messages[4], { role: "user", content: "and then?" });
  assert.deepEqual(body.tools.map(tool => tool.function.name), ["read_file"]);
  assert.equal(body.reasoning_effort, "high");
  assert.equal(body.temperature, undefined, "a model that thinks takes no temperature");
  assert.equal(body.frequency_penalty, .5);
  assert.equal(body.max_completion_tokens, undefined, "the long work takes the limit of the model");
  assert.deepEqual(body.stream_options, { include_usage: true });
  const local = w.chatBody({ ...anthropicBody, max_tokens: 4000 }, { provider: "mistral", model: "codestral", sampling: { temperature: .2, topP: .9 }, effort: "high" });
  assert.deepEqual([local.temperature, local.top_p, local.max_tokens, local.reasoning_effort, local.stream_options], [.2, .9, 4000, undefined, undefined]);
  const picture = w.chatMessages({ system: "s", messages: [{ role: "user", content: [{ type: "tool_result", tool_use_id: "r", content: [{ type: "image", source: { media_type: "image/png", data: "AAA" } }] }, { type: "text", text: "look" }] }] });
  assert.equal(picture[1].content, "(the picture follows in the next message)");
  assert.deepEqual(picture[2].content, [{ type: "image_url", image_url: { url: "data:image/png;base64,AAA" } }, { type: "text", text: "look" }]);
});

test("a stream of chat completions becomes the events of an answer, with its calls, its thoughts and what it used", async () => {
  const w = await load("openai-wire");
  const chunk = (delta, finish = null, usage) => JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) });
  const { answer, s } = await answerOf(new w.ChatStream("ollama:qwen3"), [
    chunk({ reasoning_content: "Let me look." }),
    chunk({ content: "I'll read it." }),
    chunk({ tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "read_file", arguments: "{\"pa" } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: "th\":\"a.md\"}" } }] }),
    chunk({}, "tool_calls"),
    JSON.stringify({ choices: [], usage: { prompt_tokens: 1200, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 1000 } } }),
    "[DONE]",
  ]);
  assert.equal(answer.done, true);
  assert.equal(answer.model, "ollama:qwen3", "the whole name, so that the price is that of this model");
  assert.equal(answer.stop, "tool_use");
  assert.deepEqual(answer.blocks.map(block => block.type), ["thinking", "text", "tool_use"]);
  assert.deepEqual(s.toolCalls(answer), [{ id: "call_1", name: "read_file", input: { path: "a.md" } }]);
  assert.deepEqual([answer.usage.input_tokens, answer.usage.cache_read_input_tokens, answer.usage.output_tokens], [200, 1000, 40]);
});

test("thoughts between <think> tags are told apart, also when a tag is cut between pieces", async () => {
  const w = await load("openai-wire");
  const chunk = (content, finish = null) => JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] });
  const { answer } = await answerOf(new w.ChatStream("llamacpp:qwen"), [chunk("<thi"), chunk("nk>plan it</th"), chunk("ink>\n\nDone"), chunk("", "stop")]);
  assert.deepEqual(answer.blocks.map(block => [block.type, block.thinking ?? block.text]), [["thinking", "plan it"], ["text", "Done"]]);
  assert.equal(answer.stop, "end_turn");
  const plain = await answerOf(new w.ChatStream("x"), [chunk("a <think> in the middle"), chunk("", "length")]);
  assert.equal(plain.answer.blocks[0].text, "a <think> in the middle");
  assert.equal(plain.answer.stop, "max_tokens");
});

test("a failure in the stream is told, and a stream without its end is not taken for whole", async () => {
  const w = await load("openai-wire");
  const s = await load("stream-model");
  const stream = new w.ChatStream("groq:x");
  const answer = s.newAnswer();
  const events = stream.push(JSON.stringify({ error: { message: "Rate limit reached", code: "rate_limit_exceeded" } }));
  assert.throws(() => events.forEach(event => s.addEvent(answer, event)), error => error.kind === "rate_limit_error" && /Rate limit/.test(error.message));
  const broken = await answerOf(new w.ChatStream("x"), [JSON.stringify({ choices: [{ delta: { content: "half" } }] })]);
  assert.equal(broken.answer.done, false);
});

test("a request becomes a Converse one for Bedrock, with the roles in turn and a call told in words when there are no tools", async () => {
  const b = await load("bedrock-wire");
  const body = b.converseBody(anthropicBody, "us.anthropic.claude-sonnet-4-v1:0", { temperature: 1.5, topP: .8 });
  assert.deepEqual(body.system, [{ text: "Be careful." }]);
  assert.deepEqual(body.inferenceConfig, { maxTokens: 32000, temperature: 1, topP: .8 });
  assert.deepEqual(body.toolConfig.tools.map(tool => tool.toolSpec.name), ["read_file"]);
  assert.deepEqual(body.messages[1], { role: "assistant", content: [{ text: "Reading." }, { toolUse: { toolUseId: "t1", name: "read_file", input: { path: "a.md" } } }] });
  assert.deepEqual(body.messages[2], { role: "user", content: [{ toolResult: { toolUseId: "t1", content: [{ text: "one" }], status: "success" } }, { text: "and then?" }] });
  const summary = b.converseBody({ ...anthropicBody, tools: [], max_tokens: 4000 }, "meta.llama3", {});
  assert.equal(summary.toolConfig, undefined);
  assert.deepEqual(summary.inferenceConfig, { maxTokens: 4000 });
  assert.match(summary.messages[1].content[1].text, /^\[called the tool read_file/);
  const merged = b.converseMessages({ messages: [{ role: "assistant", content: "first" }, { role: "user", content: "a" }, { role: "user", content: "b" }] }, false);
  assert.deepEqual(merged.map(message => message.role), ["user", "assistant", "user"]);
  assert.equal(merged[2].content.length, 2);
});

test("the events of ConverseStream become the events of an answer, and its exceptions are told", async () => {
  const b = await load("bedrock-wire");
  const event = (name, payload) => JSON.stringify({ event: name, payload });
  const { answer, s } = await answerOf(new b.ConverseStream("bedrock:m"), [
    event("messageStart", { role: "assistant" }),
    event("contentBlockDelta", { contentBlockIndex: 0, delta: { text: "Reading." } }),
    event("contentBlockStop", { contentBlockIndex: 0 }),
    event("contentBlockStart", { contentBlockIndex: 1, start: { toolUse: { toolUseId: "tu1", name: "read_file" } } }),
    event("contentBlockDelta", { contentBlockIndex: 1, delta: { toolUse: { input: "{\"path\":" } } }),
    event("contentBlockDelta", { contentBlockIndex: 1, delta: { toolUse: { input: "\"a.md\"}" } } }),
    event("contentBlockStop", { contentBlockIndex: 1 }),
    event("messageStop", { stopReason: "tool_use" }),
    event("metadata", { usage: { inputTokens: 900, outputTokens: 30, cacheReadInputTokens: 100 }, metrics: { latencyMs: 400 } }),
  ]);
  assert.equal(answer.done, true);
  assert.equal(answer.stop, "tool_use");
  assert.deepEqual(s.toolCalls(answer), [{ id: "tu1", name: "read_file", input: { path: "a.md" } }]);
  assert.deepEqual([answer.usage.input_tokens, answer.usage.output_tokens, answer.usage.cache_read_input_tokens], [900, 30, 100]);
  const failing = new b.ConverseStream("bedrock:m"), empty = s.newAnswer();
  assert.throws(() => failing.push(JSON.stringify({ exception: "throttlingException", message: "Too many requests" })).forEach(item => s.addEvent(empty, item)), error => error.kind === "rate_limit_error");
});

test("the lists of the services become models with their sizes and prices; OpenRouter offers only models with tools", async () => {
  const m = await load("provider-models");
  const router = m.chatModels("openrouter", [
    { id: "anthropic/claude-sonnet-4", name: "Anthropic: Claude Sonnet 4", context_length: 200000, pricing: { prompt: "0.000003", completion: "0.000015", input_cache_read: "0.0000003" }, supported_parameters: ["tools", "temperature"] },
    { id: "some/no-tools", name: "No tools", supported_parameters: ["temperature"] },
    { id: "openai/text-embedding-3-small", name: "Embedding" },
  ]);
  assert.deepEqual(router.map(item => item.id), ["openrouter:anthropic/claude-sonnet-4"]);
  assert.deepEqual([router[0].label, router[0].context, router[0].price], ["Anthropic: Claude Sonnet 4", 200000, { input: 3, output: 15, cached: .3 }]);
  const local = m.chatModels("ollama", [{ id: "qwen3:8b" }, { id: "nomic-embed-text" }]);
  assert.deepEqual(local.map(item => [item.id, item.context, item.price, item.provider]), [["ollama:qwen3:8b", 32768, null, "ollama"]]);
  const openai = m.chatModels("openai", [{ id: "gpt-5" }, { id: "gpt-4.1" }]);
  assert.deepEqual(openai.find(item => item.id === "openai:gpt-5").efforts, ["low", "medium", "high"]);
  const bedrock = m.bedrockModels({
    profiles: [{ inferenceProfileId: "us.anthropic.claude-sonnet-4-v1:0", inferenceProfileName: "US Claude Sonnet 4", status: "ACTIVE" }],
    models: [
      { modelId: "meta.llama3-70b-instruct-v1:0", modelName: "Llama 3 70B", providerName: "Meta", inferenceTypesSupported: ["ON_DEMAND"], outputModalities: ["TEXT"], responseStreamingSupported: true },
      { modelId: "amazon.titan-embed", modelName: "Embed", providerName: "Amazon", inferenceTypesSupported: ["ON_DEMAND"], outputModalities: ["EMBEDDING"] },
      { modelId: "anthropic.claude-old", modelName: "Old", providerName: "Anthropic", inferenceTypesSupported: ["ON_DEMAND"], outputModalities: ["TEXT"], modelLifecycle: { status: "LEGACY" } },
    ],
  });
  assert.deepEqual(bedrock.map(item => [item.id, item.label, item.context]), [["bedrock:us.anthropic.claude-sonnet-4-v1:0", "US Claude Sonnet 4", 200000], ["bedrock:meta.llama3-70b-instruct-v1:0", "Meta Llama 3 70B", 128000]]);
});

test("a request goes the way of its model, and a Claude model stays as it was", async () => {
  const r = await load("provider-route");
  const a = await load("agent-model");
  const p = await load("provider-list");
  const settings = p.parseSettings({ lmstudio: { on: true }, bedrock: { on: true, region: "eu-central-1", auth: "profile", profile: "dev" } });
  const request = { body: anthropicBody, betas: ["x"] };
  const claude = r.routeOf(request, a.agentModel("claude-opus-5-5"), {}, settings);
  assert.equal(claude.request, request);
  assert.deepEqual(claude.decode("{\"type\":\"ping\"}"), ["{\"type\":\"ping\"}"]);
  const local = r.routeOf(request, a.agentModel("lmstudio:qwen"), { temperature: .1 }, settings);
  assert.deepEqual(local.request.provider, { kind: "openai", id: "lmstudio", url: "http://localhost:1234/v1" });
  assert.deepEqual([local.request.body.model, local.request.body.temperature, local.request.betas], ["qwen", .1, []]);
  assert.equal(local.endpoint, "POST /chat/completions");
  const aws = r.routeOf(request, a.agentModel("bedrock:meta.llama3"), {}, settings);
  assert.deepEqual(aws.request.provider, { kind: "bedrock", region: "eu-central-1", auth: "profile", profile: "dev", model: "meta.llama3" });
  assert.ok(Array.isArray(aws.request.body.messages) && aws.request.body.model === undefined);
});

test("a model of another service has careful sizes, and its parameters are read within their bounds", async () => {
  const a = await load("agent-model");
  const local = a.agentModel("ollama:qwen3:8b");
  assert.deepEqual([local.provider, local.label, local.context, local.price], ["ollama", "qwen3:8b", 32768, null]);
  assert.deepEqual(a.contextSizes(local), [16000, 32000, 32768]);
  assert.ok(a.compactAt(local, 32768) > 16000 && a.compactAt(local, 32768) < 32768, "a small model keeps room for an answer and is not summed up at once");
  assert.equal(a.agentModel("unknown-thing").id, a.AGENT_MODELS[0].id);
  assert.deepEqual(a.contextSizes(a.agentModel("claude-sonnet-4-6")), [100000, 200000, 400000, 1000000], "the Claude sizes stay");
  assert.deepEqual(a.parseSampling({ temperature: .7, topP: 3, frequencyPenalty: -1, presencePenalty: "x" }), { temperature: .7, frequencyPenalty: -1 });
  const s = await load("session-model");
  assert.equal(s.parseChoices({ model: "ollama:qwen3:8b", sampling: { temperature: .2 } }).model, "ollama:qwen3:8b");
  assert.deepEqual(s.parseChoices({ model: "ollama:qwen3:8b", sampling: { temperature: .2 } }).sampling, { temperature: .2 });
  assert.equal(s.parseChoices({ model: "rm -rf" }).model, a.AGENT_MODELS[0].id);
});

test("the log of activity keeps whole rows only, and tells the speed and the sums", async () => {
  const l = await load("activity-model");
  const row = { at: 1, provider: "ollama", endpoint: "POST /chat/completions", model: "ollama:q", status: "ok", code: null, input: 100, output: 200, cacheRead: 50, cacheWrite: 0, cost: null, firstMs: 1000, ms: 3000 };
  assert.equal(l.tokensPerSecond(row), 100);
  assert.equal(l.tokensPerSecond({ ...row, firstMs: null }), null);
  const parsed = l.parseActivity([row, { at: 2 }, "x", { ...row, at: 3, status: "rate_limit", code: 429, cost: .5 }]);
  assert.equal(parsed.length, 2);
  assert.deepEqual(l.sumActivity(parsed), { requests: 2, failed: 1, input: 300, output: 400, cost: .5, unknownCost: true });
  assert.equal(l.parseActivity(Array.from({ length: l.MAX_ACTIVITY + 10 }, (_, at) => ({ ...row, at }))).length, l.MAX_ACTIVITY);
});
