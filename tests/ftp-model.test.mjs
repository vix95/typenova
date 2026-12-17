import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/servers/ftp-model.js");

test("saved servers are read defensively, and an address is read in every way it is typed", async () => {
  const m = await model();
  assert.equal(m.readSites(null), null);
  const read = m.readSites({ sites: [{ id: "abc1", host: " example.org ", port: 99999, security: "odd", name: "" }, { id: "../x", host: "h" }, { id: "b2", host: "" }, 7] });
  assert.deepEqual(read.sites, [{ id: "abc1", host: "example.org", name: "example.org", user: "", port: 21, security: "explicit", active: false, remoteDir: "", localDir: "" }]);
  assert.match(m.siteId(), /^[a-z0-9]{10}$/);
  assert.deepEqual(m.readAddress("example.org"), { host: "example.org", port: undefined, user: undefined, security: undefined, path: undefined });
  assert.deepEqual(m.readAddress("ftps://jan%40firma@ftp.example.org:2121/www/site"), { host: "ftp.example.org", port: 2121, user: "jan@firma", security: "explicit", path: "/www/site" });
  assert.deepEqual(m.readAddress("ftp://[::1]:21"), { host: "::1", port: 21, user: undefined, security: undefined, path: undefined });
  assert.equal(m.readAddress("bad host"), null);
  assert.equal(m.readAddress("host:70000"), null);
  assert.equal(m.readAddress("  "), null);
});

test("paths of the server and of this computer are joined, climbed and checked", async () => {
  const m = await model();
  assert.equal(m.remoteJoin("/", "a"), "/a");
  assert.equal(m.remoteJoin("/www/", "b"), "/www/b");
  assert.equal(m.remoteParent("/www/site"), "/www");
  assert.equal(m.remoteParent("/www"), "/");
  assert.equal(m.remoteNormal("../x/./y//z", "/a/b"), "/a/x/y/z");
  assert.equal(m.remoteNormal("/.."), "/");
  assert.equal(m.localJoin("C:\\Work", "a.txt"), "C:\\Work\\a.txt");
  assert.equal(m.localJoin("C:\\", "a.txt"), "C:\\a.txt");
  assert.equal(m.localJoin("/home/u", "a"), "/home/u/a");
  assert.equal(m.localParent("C:\\Work\\site\\a.txt"), "C:\\Work\\site");
  assert.equal(m.localParent("C:\\Work"), "C:\\");
  assert.ok(m.localInside("c:/work/Site/a", "C:\\Work"));
  assert.ok(!m.localInside("C:\\Workshop", "C:\\Work"));
  assert.ok(m.nameAllowed("a b.txt"));
  for (const bad of ["", " ", "a/b", "a\\b", ".", ".."]) assert.ok(!m.nameAllowed(bad), bad);
});

test("entries are sorted folders first and as people read numbers; sizes and times are written short", async () => {
  const m = await model();
  const entries = [{ name: "file 10", dir: false, size: 5, modified: 3 }, { name: "file 2", dir: false, size: 50, modified: 1 }, { name: "z", dir: true, size: 0, modified: 2 }];
  assert.deepEqual(m.sortEntries(entries, "name", true).map(e => e.name), ["z", "file 2", "file 10"]);
  assert.deepEqual(m.sortEntries(entries, "size", false).map(e => e.name), ["z", "file 2", "file 10"]);
  assert.deepEqual(m.sortEntries(entries, "modified", true).map(e => e.name), ["z", "file 2", "file 10"]);
  assert.equal(m.formatSize(0), "0 B");
  assert.equal(m.formatSize(1536), "1.5 KB");
  assert.equal(m.formatSize(1536, true), "1,5 KB");
  assert.equal(m.formatSize(5 * 1024 ** 3), "5 GB");
  assert.equal(m.formatSize(150 * 1024 * 1024), "150 MB");
  assert.equal(m.secondsLeft(50, 150, 10), 10);
  assert.equal(m.secondsLeft(0, 100, 0), null);
  assert.equal(m.formatDuration(45), "45 s");
  assert.equal(m.formatDuration(3700), "1 h 2 min");
});

test("the queue starts as many jobs as may run at once, in order, and tells how it stands", async () => {
  const m = await model();
  const job = (id, state, size = 10, done = 0) => ({ id, direction: "upload", remote: "/" + id, local: id, size, done, speed: 0, state, existing: "overwrite" });
  const jobs = [job("a", "running", 10, 4), job("b", "waiting"), job("c", "waiting"), job("d", "done", 10, 10), job("e", "failed"), job("f", "skipped")];
  assert.deepEqual(m.jobsToStart(jobs, 2).map(j => j.id), ["b"]);
  assert.deepEqual(m.jobsToStart(jobs, 3).map(j => j.id), ["b", "c"]);
  assert.deepEqual(m.jobsToStart(jobs, 1), []);
  assert.deepEqual(m.queueSummary(jobs), { waiting: 2, running: 1, done: 1, failed: 1, left: 26 });
  assert.deepEqual(m.withoutFinished(jobs).map(j => j.id), ["a", "b", "c", "e"]);
});
