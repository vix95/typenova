import test from "node:test";
import assert from "node:assert/strict";

const { iconKind } = await import("../.test-build/ui/file-kinds.js");
const { codeLanguageName } = await import("../.test-build/preview/code-language.js");

test("the kind of a file comes from its ending", () => {
  const kinds = Object.fromEntries(["Plan.md", "run.PY", "package.json", ".gitignore", "a.csv", "a.png", "a.mp4", "a.pdf", "a.ipynb", "a.zip", "a.txt", "a.exe", "LICENSE"].map(name => [name, iconKind(name)]));
  assert.deepEqual(kinds, { "Plan.md": "note", "run.PY": "code", "package.json": "data", ".gitignore": "data", "a.csv": "table", "a.png": "image", "a.mp4": "media", "a.pdf": "pdf", "a.ipynb": "notebook", "a.zip": "archive", "a.txt": "text", "a.exe": "other", LICENSE: "other" });
});

test("a language is named as people write it, and an unknown one keeps its name", () => {
  assert.deepEqual(["py", "JavaScript", "c++", "cobol"].map(codeLanguageName), ["Python", "JavaScript", "C++", "cobol"]);
});
