import test from "node:test";
import assert from "node:assert/strict";
import { added, quickItem, shortcutOf, shownShortcut } from "../.test-build/start/quick-note-model.js";

test("a quick note is one item with its hour, added where the note ends", () => {
  assert.equal(quickItem(" Buy milk\n\nand bread\n", "09:05"), "- 09:05 Buy milk\n\n  and bread");
  assert.equal(added("", "- x"), "- x\n");
  assert.equal(added("# Day", "- x"), "\n\n- x\n");
  assert.equal(added("# Day\n\n", "- x"), "- x\n");
  assert.equal(added("# Day\n\n- a\n", "- x"), "- x\n");
  assert.equal(added("- a\n  more", "- x"), "\n- x\n");
});

test("a shortcut for every program has two modifiers and leaves the Polish letters alone", () => {
  const keys = (names, code) => ({ ctrl: names.includes("c"), alt: names.includes("a"), shift: names.includes("s"), meta: names.includes("m"), code });
  assert.deepEqual(shortcutOf(keys("ca", "Space")), { shortcut: "Ctrl+Alt+Space" });
  assert.deepEqual(shortcutOf(keys("ca", "KeyN")), { problem: "letters" });
  assert.deepEqual(shortcutOf(keys("cs", "KeyN")), { shortcut: "Ctrl+Shift+KeyN" });
  assert.deepEqual(shortcutOf(keys("c", "KeyC")), { problem: "modifier" });
  assert.deepEqual(shortcutOf(keys("s", "KeyC")), { problem: "modifier" });
  assert.deepEqual(shortcutOf(keys("c", "F9")), { shortcut: "Ctrl+F9" });
  assert.deepEqual(shortcutOf(keys("ca", "Enter")), { problem: "key" });
  assert.equal(shortcutOf(keys("c", "ControlLeft")), null);
  assert.equal(shownShortcut("Ctrl+Super+KeyN"), "Ctrl+Win+N");
});
