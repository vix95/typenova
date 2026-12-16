// The map of links opens quickly on a project of many notes, and its insights name the most linked sections,
// the notes without links and the links that lead nowhere; choosing one shows it on the map, in both languages.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const FILES = 1500;
const note = i => {
  const lines = [`# Topic ${i}`, "", `About topic ${i}, see [[Topic ${(i * 7 + 3) % FILES}]] and [[Hub]].`, ""];
  for (let h = 1; h <= 4; h++) { lines.push(`## Part ${i}.${h}`, "", `Close to [[Part ${(i + h) % FILES}.${h}]].`, ""); for (let k = 1; k <= 2; k++) lines.push(`### Detail ${i}.${h}.${k}`, "", "A few words.", ""); }
  return lines.join("\n");
};
const shots = process.env.E2E_SHOTS;
const insights = `({ hidden: document.getElementById('brainInsightsPanel').hidden, expanded: document.getElementById('brainInsightsButton').getAttribute('aria-expanded'),
  active: document.getElementById('brainInsightsButton').classList.contains('is-active'), summary: document.getElementById('brainInsightsSummary').textContent,
  groups: [...document.querySelectorAll('#brainInsightsBody .brain-insights-group')].map(g => ({ title: g.querySelector('h3').textContent, items: [...g.querySelectorAll('.brain-insights-item-title')].map(i => i.textContent), about: g.querySelector('.brain-insights-about').textContent })) })`;

test("the map opens quickly and its insights lead to the sections they name", { skip }, async () => {
  const files = Object.fromEntries(Array.from({ length: FILES }, (_, i) => [`notes/n${String(i).padStart(4, "0")}.md`, note(i)]));
  Object.assign(files, {
    "hub.md": "# Hub\n\nThe centre.\n",
    "alone/lonely.md": "# Lonely\n\nNothing links here.\n",
    "alone/broken.md": "# Broken\n\nA link to [[Nowhere at all]] and to [[hub]] and to [[picture.png]].\n",
    "island/a.md": "# Island A\n\n[[Island B]]\n",
    "island/b.md": "# Island B\n\n[[Island A]]\n",
  });
  const app = await startApp({ projects: [writeFiles(workspace("map-insights"), files)] });
  try {
    await app.ready();
    const start = Date.now();
    await app.evaluate(`document.getElementById('sidebarMapTab').click()`);
    await app.waitFor(`!!document.querySelector('#brainGraph .brain-canvas') && document.getElementById('brainIndexProgress').hidden`, { what: "the map", timeout: 60000 });
    const opened = Date.now() - start;
    assert.ok(opened < 5000, `the map of ${FILES} notes opened in ${opened} ms`);
    assert.match(await app.text("#brainStatus"), /^\d[\d\s,]* (nagłówków|headings)/);

    let state = await app.evaluate(insights);
    assert.equal(state.hidden, true, "the insights start closed");
    assert.equal(state.expanded, "false");
    await app.evaluate(`document.getElementById('brainInsightsButton').click()`);
    state = await app.evaluate(insights);
    assert.equal(state.hidden, false);
    assert.equal(state.expanded, "true");
    assert.equal(state.active, true, "the pressed button shows that the panel is open");
    assert.match(state.summary, new RegExp(`^${(FILES + 5).toLocaleString("en")} notes`));
    const [hubs, lonely, broken, groups] = state.groups;
    assert.equal(hubs.items[0], "Hub", "the section all notes link to comes first");
    assert.deepEqual(lonely.items, ["lonely.md"], "only the note without any link stands alone");
    assert.deepEqual(broken.items, ["[[Nowhere at all]]"], "a link to a picture or to a note by its name is not broken");
    assert.match(groups.about, /2 separate groups/, "the island of two notes is a group of its own");
    if (shots) await app.screenshot(path.join(shots, "map-insights-en.png"));

    await app.evaluate(`[...document.querySelectorAll('#brainInsightsBody .brain-insights-item')].find(b => b.textContent.startsWith('[[Nowhere')).click()`);
    await app.waitFor(`!document.getElementById('brainPreview').hidden && document.getElementById('brainPreviewTitle').textContent === 'Broken'`, { what: "the chosen section" });

    await app.evaluate(`document.getElementById('brainInsightsPanel').focus(); document.getElementById('brainInsightsPanel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    state = await app.evaluate(insights);
    assert.equal(state.hidden, true, "Escape closes the insights");
    assert.equal(await app.evaluate(`document.body.classList.contains('graph-mode')`), true, "and leaves the map open");
    assert.equal(await app.evaluate(`document.activeElement.id`), "brainInsightsButton");

    await app.evaluate(`document.getElementById('brainInsightsButton').click(); document.getElementById('brainTreeModeButton').click()`);
    assert.equal((await app.evaluate(insights)).hidden, false, "the insights stay in the tree");
    await app.evaluate(`document.documentElement.lang = 'pl'; document.dispatchEvent(new Event('typenova:language-changed'))`);
    state = await app.evaluate(insights);
    assert.match(state.summary, new RegExp(`^${(FILES + 5).toLocaleString("pl")} notatek`));
    assert.deepEqual(state.groups.map(g => g.title.replace(/\d+$/, "")), ["Najczęściej linkowane", "Bez powiązań", "Zerwane linki", "Grupy notatek"]);
    assert.match(state.groups[3].about, /2 osobne grupy/);
    assert.match(await app.text("#brainInsightsBody .brain-insights-item-meta"), /z 1501 notatek$/, "the count of notes is in the right form");
    assert.equal(await app.evaluate(`document.getElementById('brainInsightsButton').getAttribute('aria-label')`), "Wnioski z mapy: najczęściej linkowane, bez powiązań, zerwane linki");
    assert.equal(await app.evaluate(`document.getElementById('brainCloseInsightsButton').dataset.tooltip`), "Zamknij wnioski");
    if (shots) { await app.screenshot(path.join(shots, "map-insights-pl-tree.png")); await app.evaluate(`document.documentElement.dataset.theme = "light"`); await app.sleep(300); await app.screenshot(path.join(shots, "map-insights-light.png")); }
  } finally { await app.stop(); }
});
