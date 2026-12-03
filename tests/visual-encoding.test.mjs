import test from "node:test";
import assert from "node:assert/strict";
import { nodeRadius, levelColor, fileColor, isGraphColorMode, isLightColor, labelVisibleAtZoom } from "../.test-build/graph/visual-encoding.js";

test("a higher heading is a bigger dot, and links make it grow by area, up to a limit", () => {
  const radii = [1, 2, 3, 4, 5, 6].map(level => nodeRadius(level, 0));
  for (let i = 1; i < radii.length; i++) assert.ok(radii[i] < radii[i - 1], `H${i + 1} is smaller than H${i}`);
  assert.ok(nodeRadius(2, 4) > nodeRadius(2, 1) && nodeRadius(2, 1) > nodeRadius(2, 0));
  const growth = (nodeRadius(3, 16) - nodeRadius(3, 0)) / (nodeRadius(3, 4) - nodeRadius(3, 0));
  assert.ok(growth < 2.1, "four times the links is about twice the growth of the radius, not four");
  assert.ok(nodeRadius(1, 10000) <= nodeRadius(1, 0) * 2.2 + 1e-9, "the growth is capped");
  assert.equal(nodeRadius(9, 0), nodeRadius(6, 0)); assert.equal(nodeRadius(0, -3), nodeRadius(1, 0));
});

test("every level has its own colour, for a dark and for a light theme", () => {
  for (const light of [false, true]) {
    const colors = [1, 2, 3, 4, 5, 6].map(level => levelColor(level, light));
    assert.equal(new Set(colors).size, 6);
    for (const color of colors) assert.match(color, /^#[0-9a-f]{6}$/);
  }
  assert.notEqual(levelColor(1, false), levelColor(1, true));
});

test("a file keeps its colour whatever the separator or the case of its path", () => {
  assert.equal(fileColor("C:\\Notes\\A.md"), fileColor("c:/notes/a.md"));
});

test("the colour modes, light colours and labels by zoom", () => {
  assert.ok(isGraphColorMode("level") && isGraphColorMode("file") && isGraphColorMode("uniform"));
  assert.ok(!isGraphColorMode("rainbow") && !isGraphColorMode(null));
  assert.ok(isLightColor("#ffffff") && isLightColor("edf1f7") && !isLightColor("#101521") && !isLightColor("nonsense"));
  assert.ok(labelVisibleAtZoom(1, 0.05) && !labelVisibleAtZoom(2, 0.3) && labelVisibleAtZoom(2, 0.6) && !labelVisibleAtZoom(4, 1) && labelVisibleAtZoom(4, 1.5));
});
