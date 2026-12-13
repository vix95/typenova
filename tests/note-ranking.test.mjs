import test from "node:test";
import assert from "node:assert/strict";
import { buildNotesIndex, introduction, nextToRead, plainText, rankPassages } from "../.test-build/search/note-ranking.js";

const passage = (path, index, section, text) => ({ path, name: path, index, section, line: index * 10 + 1, text });
const notes = [
  passage("plan.md", 0, "Wycofanie", "# Wycofanie\nPrzywracamy ostatnią działającą wersję."),
  passage("plan.md", 1, "Termin", "# Termin\nWydanie w piątek."),
  passage("zakupy.md", 0, "Lista", "# Lista\nMleko, chleb i nowa wersja przepisu."),
  passage("kopie.md", 0, "Kopie", "# Kopie\nKopia bazy powstaje co noc."),
];
const index = buildNotesIndex(notes);
const names = ranked => ranked.map(({ passage: p }) => `${p.path}:${p.index}`);

test("without the model the words decide", () => {
  assert.equal(names(rankPassages(index, "kopia bazy", null, 5))[0], "kopie.md:0");
  assert.deepEqual(rankPassages(index, "nic takiego", null, 5), []);
});

test("the meaning finds a passage that shares no word with the question, and the words still count", () => {
  const meaning = [{ path: "plan.md", passage: 0, score: 0.9 }, { path: "kopie.md", passage: 0, score: 0.84 }];
  assert.equal(names(rankPassages(index, "jak cofnąć wdrożenie", meaning, 5))[0], "plan.md:0");
  assert.equal(names(rankPassages(index, "wersja", [{ path: "kopie.md", passage: 0, score: 0.8 }, ...meaning], 5)).includes("plan.md:0"), true);
});

test("a result that is no longer in the notes is left out, and one note does not fill the list", () => {
  assert.deepEqual(names(rankPassages(index, "xyz", [{ path: "gone.md", passage: 0, score: 1 }], 5)), []);
  const many = buildNotesIndex(Array.from({ length: 9 }, (_, at) => passage("one.md", at, "S", "# S\nwersja")).concat(notes));
  assert.equal(names(rankPassages(many, "wersja", null, 9)).filter(name => name.startsWith("one.md")).length, 3);
});

test("of two equal notes the one used more goes first", () => {
  const twins = buildNotesIndex([passage("a.md", 0, "S", "# S\nwersja"), passage("b.md", 0, "S", "# S\nwersja")]);
  assert.deepEqual(names(rankPassages(twins, "wersja", null, 2, path => (path === "b.md" ? 1 : 0))), ["b.md:0", "a.md:0"]);
});

test("the introduction is plain text around the matching words", () => {
  assert.equal(plainText("## T\n- [x] **a** [b](c) [[n.md#s|d]]\n| x | y |\n|---|---|"), "T a b d x y");
  const long = passage("a.md", 0, "S", `# S\n${"Zwykłe zdanie o niczym. ".repeat(20)}Wersję przywraca osoba dyżurna. ${"Dalszy ciąg. ".repeat(20)}`);
  const pieces = introduction(long, "kto przywraca wersję");
  assert.deepEqual(pieces.filter(piece => piece.hit).map(piece => piece.text), ["Wersję", "przywraca"]);
  assert.ok(pieces[0].text.startsWith("…") && pieces.at(-1).text.endsWith("…"));
  assert.ok(pieces.map(piece => piece.text).join("").length < 260);
  assert.equal(introduction(notes[3], "zupełnie co innego")[0].text, "Kopia bazy powstaje co noc.");
});

test("the model reads the notes in use first, then the short ones, and the huge files last", () => {
  const waiting = new Map([["log.md", Array(400).fill("x")], ["b.md", ["x", "x"]], ["a.md", ["x"]], ["used.md", Array(30).fill("x")]]);
  const order = [];
  for (let path = nextToRead(waiting, p => (p === "used.md" ? .5 : 0)); path; path = nextToRead(waiting, p => (p === "used.md" ? .5 : 0))) { order.push(path); waiting.delete(path); }
  assert.deepEqual(order, ["used.md", "a.md", "b.md", "log.md"]);
});
