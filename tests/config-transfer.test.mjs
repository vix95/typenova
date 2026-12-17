import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/settings/config-transfer-model.js");

test("the whole configuration goes into one file without secrets, and comes back", async () => {
  const m = await model();
  const entries = [["typenova.theme", "dark"], ["typenova.language", "pl"], ["typenova.ai.apiKey", "sk-123"], ["typenova.servers.password", "x"], ["other.key", "1"], ["typenova.pendingImport", "{}"], ["typenova.openSession.v1", "{\"tabs\":[]}"]];
  const file = m.makeConfig("0.5.203", new Date("2026-12-17T10:00:00Z"), entries, { tasks: { boards: [] }, "agent-sessions": [1], mottos: { mottos: ["a"] } });
  assert.deepEqual(Object.keys(file.settings), ["typenova.language", "typenova.openSession.v1", "typenova.theme"]);
  assert.deepEqual(Object.keys(file.data), ["tasks", "mottos"]);
  assert.equal(file.exported, "2026-12-17T10:00:00.000Z");
  const back = m.readConfig(JSON.stringify(file));
  assert.deepEqual(back, file);
  assert.equal(m.readConfig("{}"), null);
  assert.equal(m.readConfig("not json"), null);
  assert.deepEqual(m.readConfig(JSON.stringify({ ...file, settings: { "typenova.theme": "light", "typenova.ai.apiKey": "leak", "typenova.size": 5 } })).settings, { "typenova.theme": "light" });
  const after = m.settingsAfterImport([["typenova.theme", "dark"], ["typenova.wrap", "1"], ["typenova.ai.apiKey", "keep"]], { "typenova.theme": "light" });
  assert.deepEqual(after, { remove: ["typenova.wrap"], write: { "typenova.theme": "light" } });
});

test("the settings shared in a file leave out what belongs to this computer, and are applied back", async () => {
  const m = await model();
  for (const key of ["typenova.theme", "typenova.look.marker", "typenova.language", "typenova.wrap", "typenova.terminal.fontSize", "typenova.spell.languages"]) assert.ok(m.settingShared(key), key);
  for (const key of ["typenova.openSession.v1", "typenova.projectRoots", "typenova.groups.v1", "typenova.terminal.layout", "typenova.dataFile.tasks", "typenova.settingsFile", "typenova.ai.apiKey", "typenova.servers.quick", "typenova.widths"]) assert.ok(!m.settingShared(key), key);
  const file = m.makeSettingsFile([["typenova.theme", "dark"], ["typenova.openSession.v1", "{}"], ["typenova.wrap", "1"]]);
  assert.deepEqual(file.settings, { "typenova.theme": "dark", "typenova.wrap": "1" });
  assert.deepEqual(m.readSettingsFile(JSON.stringify(file)), file);
  assert.equal(m.readSettingsFile("{}"), null);
  const apply = m.settingsToApply([["typenova.theme", "light"], ["typenova.wrap", "1"], ["typenova.minimap", "0"], ["typenova.openSession.v1", "x"]], file);
  assert.deepEqual(apply, { remove: ["typenova.minimap"], write: { "typenova.theme": "dark" } });
});
