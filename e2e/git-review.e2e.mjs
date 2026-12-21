// The Git window, nearly as large as the screen, with Close at its top right and two layouts: in "Review" the changed files of a commit and their
// change are in the middle, the commits and the chosen one's message on the right; the work not yet committed is reviewed and committed there.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp } from "./harness.mjs";
import { git, makeRepo } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const DIALOG = "dialog.git-dialog[open]";

test("the Git window reviews the changes of commits and commits the ticked work", { skip }, async () => {
  const { work: repo } = makeRepo("git-review", { "notes.md": "# Notes\n\nOne\nTwo\nThree\n", "plan.md": "# Plan\n" });
  fs.writeFileSync(path.join(repo, "notes.md"), "# Notes\n\nOne\nTwo, changed\nThree\nFour\n");
  git(repo, "add", "-A");
  git(repo, "-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-q", "-m", "Change the notes");
  // Work not yet committed: one file to commit and one to leave.
  fs.appendFileSync(path.join(repo, "notes.md"), "Five\n");
  fs.writeFileSync(path.join(repo, "draft.md"), "# Draft\n");
  const app = await startApp({ projects: [repo] });
  try {
    await app.ready();
    await app.evaluate(`localStorage.removeItem('typenova.git.layout'); document.getElementById('sidebarGitHistory').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .git-commits .git-row')`, { what: "the Git window", timeout: 30000 });
    // Nearly the whole screen, and Close at the top right.
    const box = await app.evaluate(`(() => { const d = document.querySelector('${DIALOG}').getBoundingClientRect(), c = document.querySelector('${DIALOG} .git-close').getBoundingClientRect(); return { width: d.width / innerWidth, height: d.height / innerHeight, closeRight: d.right - c.right, closeTop: c.top - d.top }; })()`);
    assert.ok(box.width > 0.95 && box.height > 0.93, `the window is large (${JSON.stringify(box)})`);
    assert.ok(box.closeRight < 40 && box.closeTop < 40, "Close is at the top right");
    assert.match(await app.evaluate(`document.querySelector('${DIALOG} .git-close').getAttribute('aria-label')`), /Close|Zamknij/);

    // The review layout: the middle holds the files and the change, the right the commits and the message.
    await app.evaluate(`document.querySelector('${DIALOG} .git-layouts [data-layout="review"]').click()`);
    await app.evaluate(`document.querySelector('${DIALOG} .git-commits .git-row').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .git-review-middle .git-file') && document.querySelector('${DIALOG} .git-review-middle .git-diff-line.add')`, { what: "the change of the commit in the middle" });
    assert.equal(await app.evaluate(`!!document.querySelector('${DIALOG} .git-review-side .git-commits') && /Change the notes/.test(document.querySelector('${DIALOG} .git-review-about').innerText)`), true, "the commits and the message on the right");
    assert.match(await app.evaluate(`document.querySelector('${DIALOG} .git-review-middle .git-diff').innerText`), /Two, changed/);
    if (shots) await app.screenshot(path.join(shots, "git-review.png"));

    // The work: reviewed with its change, one file left out, committed with a message.
    await app.evaluate(`document.querySelector('${DIALOG} .git-work-entry').click()`);
    await app.waitFor(`document.querySelectorAll('${DIALOG} .git-work-file').length === 2 && /Five/.test(document.querySelector('${DIALOG} .git-review-middle .git-diff')?.innerText ?? '')`, { what: "the work to commit" });
    assert.match(await app.evaluate(`document.querySelector('${DIALOG} .git-work-entry').textContent`), /2/);
    await app.evaluate(`document.querySelector('${DIALOG} .git-work-file[data-path="draft.md"] input').click()`);
    await app.evaluate(`(() => { const box = document.querySelector('${DIALOG} .git-commit-form textarea'); box.value = 'Add the fifth line'; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    if (shots) await app.screenshot(path.join(shots, "git-commit.png"));
    await app.evaluate(`document.querySelector('${DIALOG} .git-commit-button').click()`);
    await app.waitFor(`document.querySelectorAll('${DIALOG} .git-work-file').length === 1`, { what: "the work after the commit", timeout: 20000 });
    assert.equal(git(repo, "log", "-1", "--format=%s").trim(), "Add the fifth line");
    assert.deepEqual(git(repo, "show", "--name-only", "--format=", "HEAD").trim().split("\n"), ["notes.md"], "only the ticked file");
    assert.match(git(repo, "status", "--porcelain"), /\?\? draft\.md/, "the left one stays as it was");
    // The new commit is on the line of commits.
    await app.waitFor(`/Add the fifth line/.test(document.querySelector('${DIALOG} .git-commits').innerText)`, { what: "the new commit in the list" });

    // The layout is remembered.
    await app.evaluate(`document.querySelector('${DIALOG} .git-close').click()`);
    await app.evaluate(`document.getElementById('sidebarGitHistory').click()`);
    await app.waitFor(`document.querySelector('${DIALOG}.is-review')`, { what: "the review layout again" });
  } finally { await app.stop(); }
});

test("a binary or a huge file is not drawn, and the window does not stop", { skip }, async () => {
  const lines = count => Array.from({ length: count }, (_, i) => `line ${i}`).join("\n") + "\n";
  const { work: repo } = makeRepo("git-review-large", { "a-picture.bin": "x", "b-log.txt": lines(10), "c-long.txt": lines(10), "d-note.md": "# Note\n" });
  fs.writeFileSync(path.join(repo, "a-picture.bin"), Buffer.alloc(40_000_000, 0));
  fs.writeFileSync(path.join(repo, "c-long.txt"), lines(9000));
  git(repo, "add", "c-long.txt");
  git(repo, "-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-q", "-m", "A long change");
  fs.writeFileSync(path.join(repo, "b-log.txt"), lines(120_000));
  fs.appendFileSync(path.join(repo, "d-note.md"), "More\n");
  const app = await startApp({ projects: [repo] });
  const notice = `document.querySelector('${DIALOG} .git-review-middle .git-change-notice')?.innerText ?? ''`;
  try {
    await app.ready();
    await app.evaluate(`localStorage.setItem('typenova.git.layout', 'review'); document.getElementById('sidebarGitHistory').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .git-work-entry')`, { what: "the Git window", timeout: 30000 });
    // The first file of the work is the binary one: its sizes, no lines, and the page answers at once.
    await app.evaluate(`document.querySelector('${DIALOG} .git-work-entry').click()`);
    await app.waitFor(`/binar/i.test(${notice})`, { what: "the binary notice", timeout: 20000 });
    assert.match(await app.evaluate(notice), /38[,.]1 MB/);
    if (shots) await app.screenshot(path.join(shots, "git-binary.png"));
    const started = Date.now();
    await app.evaluate(`1`);
    assert.ok(Date.now() - started < 1000, "the window answers");
    // A large text: a notice, and the change when asked for, drawn up to a limit.
    await app.evaluate(`document.querySelector('${DIALOG} .git-work-file[data-path="b-log.txt"] .git-file-open').click()`);
    await app.waitFor(`/too large|zbyt duża/i.test(${notice})`, { what: "the large notice" });
    await app.evaluate(`document.querySelector('${DIALOG} .git-change-force').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .git-review-middle .git-change-more')`, { what: "the change drawn up to the limit", timeout: 30000 });
    assert.ok(await app.evaluate(`document.querySelectorAll('${DIALOG} .git-review-middle .git-diff-line').length`) <= 5000);
    if (shots) await app.screenshot(path.join(shots, "git-large.png"));
    // A long change of a commit is drawn only when asked for.
    await app.evaluate(`document.querySelector('${DIALOG} .git-commits .git-row').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .git-review-middle .git-file')`, { what: "the commit" });
    await app.waitFor(`/too large|zbyt duża/i.test(${notice})`, { what: "the large notice of the commit" });
    await app.evaluate(`document.querySelector('${DIALOG} .git-change-force').click()`);
    await app.waitFor(`document.querySelectorAll('${DIALOG} .git-review-middle .git-diff-line').length > 3000`, { what: "the long change of the commit" });
  } finally { await app.stop(); }
});

test("a right click never opens the browser menu, and the program's own menus still open", { skip }, async () => {
  const { work: repo } = makeRepo("git-nomenu", { "notes.md": "# Notes\n" });
  const app = await startApp({ projects: [repo] });
  try {
    await app.ready();
    await app.evaluate(`document.getElementById('sidebarGitHistory').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .git-commits .git-row')`, { what: "the Git window", timeout: 30000 });
    // dispatchEvent answers false when the default (the browser menu) was stopped.
    const rightClick = selector => app.evaluate(`(() => { const t = document.querySelector(${JSON.stringify(selector)}); const r = t.getBoundingClientRect(); return t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); })()`);
    for (const target of [`${DIALOG} .git-branch`, `${DIALOG} .git-section`, `${DIALOG}`, "#projectFiles", "body"]) {
      assert.equal(await app.evaluate(`!!document.querySelector(${JSON.stringify(target)})`), true, `${target} is there`);
      assert.equal(await rightClick(target), false, `no browser menu on ${target}`);
    }
    assert.equal(await rightClick(`${DIALOG} .git-commits .git-row`), false);
    await app.waitFor(`!!document.querySelector('.git-menu:not([hidden]) [role="menuitem"]')`, { what: "the own menu of a commit" });
  } finally { await app.stop({ force: true }); }
});
