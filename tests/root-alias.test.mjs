import test from "node:test";
import assert from "node:assert/strict";
import { aliasOfConfig, cleanAlias, MAX_ALIAS_LENGTH, withAlias } from "../.test-build/project/root-alias-model.js";
import { isEmptyProjectConfig, withTerminals } from "../.test-build/terminal/terminal-model.js";

test("an alias is one line without spaces around it", () => {
  assert.equal(cleanAlias("  my \n\t notes "), "my notes");
  assert.equal(cleanAlias(" \n "), "");
});

test("the alias of a config: a usable text, or none", () => {
  assert.equal(aliasOfConfig({ alias: " my notes " }), "my notes");
  for (const alias of [undefined, null, 7, ["a"], { a: 1 }, "  "]) assert.equal(aliasOfConfig({ alias }), "");
  assert.equal(aliasOfConfig({ alias: "x".repeat(500) }).length, MAX_ALIAS_LENGTH);
});

test("setting and removing an alias keeps the other parts of the config, and leaves the config given alone", () => {
  const config = { version: 1, terminals: [{ id: "a" }], other: true };
  const named = withAlias(config, " my  notes ");
  assert.deepEqual(named, { ...config, alias: "my notes" });
  assert.equal("alias" in config, false);
  assert.deepEqual(withAlias(named, ""), config);
});

test("a config with only an alias is worth a file, also after its last terminal is gone; without the alias it is not", () => {
  const config = withTerminals({ alias: "notes", terminals: [{ id: "a" }] }, [], null);
  assert.equal(config.alias, "notes");
  assert.equal(isEmptyProjectConfig(config), false);
  assert.equal(isEmptyProjectConfig(withAlias(config, "")), true);
});
