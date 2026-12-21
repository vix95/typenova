import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/privacy/incognito-model.js");

test("a hidden folder hides all it holds, without case and with either separator", async () => {
  const m = await model();
  const hidden = ["D:\\Repos\\Private", "C:/notes/diary.md"];
  assert.ok(m.isHidden("d:/repos/private", hidden));
  assert.ok(m.isHidden("D:\\Repos\\Private\\a\\b.md", hidden));
  assert.ok(m.isHidden("c:\\Notes\\diary.md", hidden));
  assert.ok(!m.isHidden("D:\\Repos\\PrivateNot\\a.md", hidden));
  assert.ok(!m.isHidden("C:/notes/diary.md.bak", hidden));
  assert.deepEqual(m.readHidden(["a", "", 3, "A/", "b"]), ["a", "b"]);
  assert.deepEqual(m.withHidden(["D:/a/b.md"], "D:/a"), ["D:/a"], "a folder takes the place of what it holds");
  assert.deepEqual(m.withHidden(["D:/a"], "D:/a/b.md"), ["D:/a"], "already hidden by its folder");
});
