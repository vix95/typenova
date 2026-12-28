import test from "node:test";
import assert from "node:assert/strict";

const load = () => import("../.test-build/agent/chat-model.js");
const user = (id, text, images = []) => ({ id, role: "user", text, images });
const answer = (id, text, state = "done") => ({ id, role: "assistant", text, thought: "", model: "m", state });

test("a new chat takes the choices and is kept and read back whole", async () => {
  const { newChat, parseChat, chatHeadOf, defaultChatChoices } = await load();
  const chat = newChat("c1", { ...defaultChatChoices(), sampling: { temperature: .4 } }, 100);
  chat.turns.push(user("u1", "Hello", [{ mediaType: "image/png", data: "AAAA" }]), answer("a1", "Hi"));
  chat.instructions = "Be short.";
  const back = parseChat(JSON.stringify(chat));
  assert.deepEqual(back, chat);
  assert.deepEqual(chatHeadOf(chat), { id: "c1", title: "", created: 100, updated: 100 });
});

test("a broken file is no chat, and what does not belong is left out", async () => {
  const { parseChat, parseChatHeads } = await load();
  assert.equal(parseChat("{"), null);
  assert.equal(parseChat(JSON.stringify({ id: "../x", turns: [] })), null);
  const chat = parseChat(JSON.stringify({ id: "c2", model: "not a model!", turns: [{ id: "u", role: "user", text: "a", images: [{ mediaType: "text/html", data: "x" }] }, { role: "user" }, { id: "s", role: "system" }] }));
  assert.equal(chat.turns.length, 1);
  assert.deepEqual(chat.turns[0].images, []);
  assert.match(chat.model, /^claude-/);
  assert.deepEqual(parseChatHeads(JSON.stringify([{ id: "a", title: "T", created: 1, updated: 2 }, { id: "../b" }, 7])), [{ id: "a", title: "T", created: 1, updated: 2 }]);
  assert.deepEqual(parseChatHeads("nope"), []);
});

test("an answer that was coming when the program closed is read as stopped", async () => {
  const { parseChat } = await load();
  const chat = parseChat(JSON.stringify({ id: "c3", turns: [user("u", "a"), answer("a", "half", "writing")] }));
  assert.equal(chat.turns[1].state, "stopped");
});

test("the messages begin with the person, leave out failed answers and join what is on one side", async () => {
  const { chatMessages } = await load();
  const { messages, left } = chatMessages([answer("a0", "Welcome"), user("u1", "First"), answer("a1", "", "failed"), user("u2", "Second", [{ mediaType: "image/png", data: "AAAA" }])], 10_000);
  assert.equal(left, 1);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, "user");
  assert.deepEqual(messages[0].content.map(block => block.type), ["text", "image", "text"]);
  assert.equal(messages[0].content[0].text, "First");
});

test("only the newest turns that fit are given, and the last message always", async () => {
  const { chatMessages } = await load();
  const long = "x".repeat(4000);
  const turns = [user("u1", long), answer("a1", long), user("u2", long), answer("a2", "short"), user("u3", "last")];
  const some = chatMessages(turns, 1100);
  assert.deepEqual(some.messages.map(message => message.content.map(block => block.text.length)), [[4000], [5], [4]]);
  assert.equal(some.left, 2);
  const none = chatMessages([user("u1", long)], 10);
  assert.equal(none.messages.length, 1, "the last message is given even when it alone is larger");
  assert.equal(chatMessages([user("u1", "a"), answer("a1", "b")], 0).messages.length, 0, "an answer alone does not begin the messages");
});

test("a picture without words gets a word for the service, which refuses an empty text", async () => {
  const { chatMessages } = await load();
  const { messages } = chatMessages([user("u1", "  ", [{ mediaType: "image/jpeg", data: "BBBB" }])], 10_000);
  assert.equal(messages[0].content.at(-1).text, "(see the picture)");
});

test("the budget is most of a small model and a part of a large one", async () => {
  const { chatBudget } = await load();
  const { agentModel, outsideModel } = await import("../.test-build/agent/agent-model.js");
  assert.equal(chatBudget(outsideModel("engine:qwen", { context: 16384 })), 11468);
  assert.equal(chatBudget(agentModel("claude-opus-5-5")), 170000);
});

test("the rules carry the date and the instructions of the chat", async () => {
  const { chatSystem } = await load();
  assert.match(chatSystem("", "2026-12-28"), /Today is 2026-12-28\.$/);
  assert.match(chatSystem("  Answer in rhymes. ", "2026-12-28"), /instructions for this chat:\nAnswer in rhymes\.$/);
});

test("chats are found by their title, the newest first", async () => {
  const { findChats } = await load();
  const heads = [{ id: "a", title: "Recipe for bread", created: 1, updated: 1 }, { id: "b", title: "Trip to Kraków", created: 2, updated: 5 }, { id: "c", title: "BREAD again", created: 3, updated: 3 }];
  assert.deepEqual(findChats(heads, "").map(head => head.id), ["b", "c", "a"]);
  assert.deepEqual(findChats(heads, " bread ").map(head => head.id), ["c", "a"]);
  assert.deepEqual(findChats(heads, "kraków").map(head => head.id), ["b"]);
});

test("the title comes from the first message and the whole chat can be Markdown", async () => {
  const { chatTitle, chatMarkdown, newChat, defaultChatChoices } = await load();
  assert.equal(chatTitle("How do I\nbake bread?"), "How do I bake bread?");
  assert.ok(chatTitle("word ".repeat(40)).endsWith("…"));
  const chat = newChat("c", defaultChatChoices(), 0);
  chat.title = "Bread";
  chat.turns.push(user("u", "How?"), answer("a", "Like this.\n"), answer("b", "", "failed"));
  assert.equal(chatMarkdown(chat, { person: "You", model: "Model" }), "# Bread\n\n**You:**\n\nHow?\n\n**Model:**\n\nLike this.\n");
});
