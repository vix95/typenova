// What the tests of the "Code" page share: a project, the program with the server that plays the Claude API, and the steps of a person on the page.
import { startApp, workspace, writeFiles } from "./harness.mjs";
import { git } from "./helpers.mjs";

export const KEY = "sk-ant-test-0123456789";
export const shot = async (app, name) => { if (process.env.E2E_SHOTS) await app.screenshot(`${process.env.E2E_SHOTS}/code-${name}.png`); };
export const results = body => body.messages.at(-1).content.filter(block => block.type === "tool_result");

export function project(name, files) {
  const folder = writeFiles(workspace(name), files);
  git(folder, "init", "-q", "-b", "main");
  return folder;
}

export async function start(claude, options) {
  process.env.TYPENOVA_E2E_CLAUDE_URL = claude.url;
  const app = await startApp(options);
  await app.ready();
  return app;
}
export const giveKey = app => app.evaluate(`window.__TAURI_INTERNALS__.invoke('secret_store', { name: 'anthropic-api-key', value: '${KEY}' }).then(() => location.reload())`).then(() => app.sleep(1500)).then(() => app.ready());

export async function write(app, message) {
  await app.waitFor(`document.querySelector('.code-field')?.getBoundingClientRect().height > 0`, { what: "the message field" });
  await app.evaluate(`document.querySelector('.code-field').focus()`);
  await app.type(message);
  await app.key("Enter", "Enter", 13);
}
export const press = (app, words, within = "#codePage") => app.waitFor(`(() => { const b = [...document.querySelectorAll('${within} button')].find(b => b.getBoundingClientRect().height > 0 && !b.disabled && ${words}.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: `the button ${words}` });
/** The agent has begun with what was said and is done with it. */
export const idle = async app => { await app.sleep(400); await app.waitFor(`document.querySelector('.code-status').hidden`, { timeout: 40000, what: "the agent to finish" }); await app.sleep(150); };
export const conversation = app => app.evaluate(`document.querySelector('.code-entries').innerText`);
