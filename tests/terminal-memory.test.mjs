import test from "node:test";
import assert from "node:assert/strict";
import { isScreenAnswer, MAX_HISTORY, parseHistory, parseMark, parseSavedTerminal, searchHistory, typedText, withCommands } from "../.test-build/terminal/terminal-memory-model.js";

const entry = (command, folder = "C:/p", terminal = "t1", at = 1) => ({ command, folder, terminal, name: "PowerShell", at });

test("a mark counts only with the key of its own shell", () => {
  assert.deepEqual(parseMark("key1;D;C:\\Repos\\a b", "key1"), { kind: "folder", folder: "C:\\Repos\\a b" });
  assert.deepEqual(parseMark("key1;C;echo \\\\n\\nls; pwd", "key1"), { kind: "command", command: "echo \\n\nls; pwd" });
  assert.equal(parseMark("other;D;//evil/share", "key1"), null);
  assert.equal(parseMark(";D;C:/x", ""), null, "a shell started without marks has none");
  assert.equal(parseMark("key1;C;  ", "key1"), null);
  assert.equal(parseMark("key1;X;a", "key1"), null);
});

test("the answers of the screen are not typing", () => {
  for (const answer of ["\x1b[12;1R", "\x1b[?1;2c", "\x1b[I", "\x1b[O", "\x1b[1;1R\x1b[?1;2c"]) assert.ok(isScreenAnswer(answer), JSON.stringify(answer));
  for (const typed of ["a", "\r", "\x1b[A", "\x03", "\x1b[200~text\x1b[201~", ""]) assert.ok(!isScreenAnswer(typed), JSON.stringify(typed));
});

test("what was typed is read from the screen after the prompt, over wrapped rows", () => {
  assert.equal(typedText(["C:\\p>npm run dev   "], 5), "npm run dev");
  assert.equal(typedText(["C:\\p>npm ru", "n dev      "], 5), "npm run dev");
  assert.equal(typedText(["Password:    "], 9), "", "a hidden answer leaves nothing");
  assert.equal(typedText([], 0), "");
});

test("a command run again in the same folder moves to the top, and the history has a limit", () => {
  let history = withCommands([], [entry("a"), entry("b")]);
  assert.deepEqual(history.map(item => item.command), ["b", "a"]);
  history = withCommands(history, [entry("a", "c:\\P", "t1", 9)]);
  assert.deepEqual(history.map(item => item.command), ["a", "b"]);
  assert.equal(history[0].at, 9);
  assert.equal(withCommands(history, [entry("a", "C:/other")]).length, 3, "another folder is another entry");
  assert.equal(withCommands([], Array.from({ length: MAX_HISTORY + 5 }, (_, n) => entry(`c${n}`))).length, MAX_HISTORY);
});

test("the history is searched by words of the command and the folder", () => {
  const history = [entry("npm run dev", "D:/web"), entry("cargo test", "D:/web/src-tauri", "t2"), entry("npm test", "D:/api")];
  assert.deepEqual(searchHistory(history, "NPM web").map(item => item.command), ["npm run dev"]);
  assert.deepEqual(searchHistory(history, "", "t2").map(item => item.command), ["cargo test"]);
  assert.equal(searchHistory(history, " ").length, 3);
});

test("damaged files are treated as empty", () => {
  for (const raw of ["", "{", "[]", "null", '{"screen":1,"at":2}', '{"screen":"x"}']) assert.equal(parseSavedTerminal(raw), null, raw);
  assert.deepEqual(parseSavedTerminal('{"screen":"x","at":5,"folder":"","running":7}'), { root: null, folder: null, running: null, last: null, screen: "x", at: 5 });
  assert.deepEqual(parseHistory("{}"), []);
  assert.deepEqual(parseHistory('[{"command":"a","at":1},{"command":2,"at":1},null]'), [{ command: "a", folder: null, terminal: "", name: "", at: 1 }]);
});

test("the beginning of a command that was read too early gives way to the whole one", async () => {
  const { withCommands } = await import("../.test-build/terminal/terminal-memory-model.js");
  const entry = (command, terminal = "t") => ({ command, folder: null, terminal, name: "", at: 1 });
  const commands = list => list.map(item => item.command);
  const history = withCommands([], [entry("c", "other"), entry("c"), { ...entry("cd inner"), corrects: "c" }]);
  assert.deepEqual(commands(history), ["cd inner", "c"], "of this terminal only");
  assert.equal("corrects" in history[0], false, "nothing more is stored");
  assert.deepEqual(commands(withCommands([entry("ls"), entry("c")], [{ ...entry("cd"), corrects: "c" }])), ["cd", "ls", "c"], "only the newest entry can be such a beginning");
});
