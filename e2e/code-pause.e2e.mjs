// A turn paused while a tool of the service ran (code execution) and a message written after it: the call without its result is left out of the
// history, so the session goes on instead of every later request being refused. The Claude API is played by a server on this computer, which
// refuses such a history as the real one does.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists } from "./harness.mjs";
import { conversation, giveKey, idle, project, start, write } from "./code-steps.mjs";
import { startFakeClaude, text } from "./fake-claude.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const PAUSES = 11;

/** What the real service refuses: a call of one of its tools without its result in the answers before a message of the person. */
function unanswered(messages) {
  for (let index = 0; index < messages.length; index++) {
    if (messages[index].role !== "assistant") continue;
    let end = index;
    while (messages[end + 1]?.role === "assistant") end++;
    if (end < messages.length - 1) {
      const run = messages.slice(index, end + 1).flatMap(message => message.content);
      const answered = new Set(run.filter(block => block.type?.endsWith("_tool_result")).map(block => block.tool_use_id));
      const open = run.find(block => block.type === "server_tool_use" && !answered.has(block.id));
      if (open) return open.id;
    }
    index = end;
  }
  return null;
}

test("a paused code execution and a message after it do not break the session", { skip, timeout: 180000 }, async () => {
  const folder = project("code-pause", { "a.md": "one\n" });
  const claude = await startFakeClaude((body, number) => {
    const open = unanswered(body.messages);
    if (open) return { status: 400, error: { type: "invalid_request_error", message: `\`code_execution\` tool use with id \`${open}\` was found without a corresponding \`code_execution_tool_result\` block` } };
    if (number <= PAUSES) return { blocks: [text("Running the code."), { type: "server_tool_use", id: "srvtoolu_paused", name: "code_execution", input: { code: "print(1)" } }], stop: "pause_turn" };
    return { blocks: [text("Going on fine.")] };
  });
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await write(app, "Run some code");
    await idle(app);
    await write(app, "Now something else");
    await idle(app);
    const said = await conversation(app);
    assert.match(said, /Going on fine\./, said.slice(-400));
    assert.doesNotMatch(said, /without a corresponding/, "the service did not refuse the history");
    assert.equal(unanswered(claude.requests.at(-1).body.messages), null);
  } finally { await app.stop(); await claude.close(); }
});
