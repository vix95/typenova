import test from "node:test";
import assert from "node:assert/strict";
import { editorScrollFor, previewScrollFor } from "../.test-build/editor/scroll-map.js";

/** A document whose second half is three times as tall in the preview as in the editor (tables, pictures). */
const panes = ({ editorHeight = 2000, editorView = 700, previewView = 800 } = {}) => {
  const half = editorHeight / 2, previewHeight = half + half * 3;
  return {
    editorMax: editorHeight + 20 - editorView, previewMax: previewHeight + 77 - previewView, editorHeight, previewHeight,
    previewAt: y => { const at = Math.max(0, Math.min(editorHeight, y)); return at <= half ? at : half + (at - half) * 3; },
  };
};

test("the start belongs to the start and the end to the end, both ways", () => {
  const p = panes();
  assert.equal(previewScrollFor(p, 0), 0);
  assert.equal(previewScrollFor(p, p.editorMax), p.previewMax);
  assert.equal(editorScrollFor(p, 0), 0);
  assert.equal(editorScrollFor(p, p.previewMax), p.editorMax);
});

test("going to the other pane and back ends in the same place", () => {
  const p = panes();
  for (let top = 0; top <= p.previewMax; top += 37) assert.ok(Math.abs(previewScrollFor(p, editorScrollFor(p, top)) - top) < 3, `preview ${top}`);
});

test("near the end a small step of the editor is a small step of the preview", () => {
  const p = panes();
  const end = previewScrollFor(p, p.editorMax), before = previewScrollFor(p, p.editorMax - 20);
  assert.ok(end - before > 0 && end - before < 120, `${end - before}`);
});

test("the preview goes on as the editor goes on", () => {
  const p = panes();
  let last = -1;
  for (let top = 0; top <= p.editorMax; top += 5) { const now = previewScrollFor(p, top); assert.ok(now >= last); last = now; }
});

test("a document that fits in the editor moves nothing", () => {
  const p = panes({ editorHeight: 300 });
  assert.ok(p.editorMax < 0);
  assert.equal(previewScrollFor(p, 0), 0);
  assert.equal(editorScrollFor(p, 100), 0);
});
