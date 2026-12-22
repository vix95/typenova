import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/dictation/dictation-model.js");

test("spoken words join the text without touching or doubling spaces", async () => {
  const { joinSpoken } = await model();
  assert.equal(joinSpoken("", " Dzień dobry. ", ""), "Dzień dobry.");
  assert.equal(joinSpoken("Dzień dobry.", "Zaczynamy.", ""), " Zaczynamy.");
  assert.equal(joinSpoken("Dzień dobry. ", "Zaczynamy.", ""), "Zaczynamy.");
  assert.equal(joinSpoken("- ", "point", ""), "point");
  assert.equal(joinSpoken("(", "aside", ")"), "aside");
  assert.equal(joinSpoken("„", "cytat", "”"), "cytat");
  assert.equal(joinSpoken("one", "two", "three"), " two ");
  assert.equal(joinSpoken("one", "two", " three"), " two");
  assert.equal(joinSpoken("one", ", and", ""), ", and");
  assert.equal(joinSpoken("one", "  ", ""), "");
});

test("the language and the size are read safely", async () => {
  const { readLanguage, megabytes } = await model();
  assert.deepEqual(["pl", "en", "auto", null, "de"].map(readLanguage), ["pl", "en", "auto", "auto", "auto"]);
  assert.equal(megabytes(251_557_438), 252);
});
