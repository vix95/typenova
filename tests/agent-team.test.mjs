import test from "node:test";
import assert from "node:assert/strict";

const load = () => import("../.test-build/agent/team-model.js");

let counter = 0;
const id = () => `id${++counter}`;

test("a template makes a team that works, in both languages", async () => {
  const { teamFromTemplate, teamProblems } = await load();
  const steps = teamFromTemplate("idea-code-review", "pl", id, 1);
  assert.equal(steps.name, "Pomysł → Kod → Recenzja");
  assert.deepEqual(steps.members.map(member => member.access), ["read", "all", "read"]);
  assert.equal(steps.steps.length, 3);
  assert.equal(steps.steps[2].back, steps.steps[1].id, "the review sends the work back to the code");
  assert.deepEqual(teamProblems(steps), []);
  const lead = teamFromTemplate("lead-and-three", "en", id, 1);
  assert.equal(lead.kind, "lead");
  assert.equal(lead.lead, lead.members[0].id);
  assert.equal(lead.members.length, 4);
  assert.deepEqual(teamProblems(lead), []);
});

test("what keeps a team from working is found", async () => {
  const { newTeam, newMember, teamProblems } = await load();
  assert.deepEqual(teamProblems(newTeam("t", "", 0)), ["no-name", "no-members", "no-steps"]);
  const team = { ...newTeam("t", "A", 0), members: [newMember("a", "A")], steps: [{ id: "s1", member: "a", task: "", back: "s2" }, { id: "s2", member: "gone", task: "", back: null }] };
  assert.deepEqual(teamProblems(team), ["unknown-member", "back-ahead"]);
  assert.deepEqual(teamProblems({ ...team, kind: "lead", lead: "nobody" }), ["no-lead"]);
  assert.deepEqual(teamProblems({ ...team, kind: "lead", lead: "a" }), ["lead-alone"]);
});

test("teams are read back from what was stored, and what is wrong is left out", async () => {
  const { parseTeams, teamFromTemplate } = await load();
  const team = teamFromTemplate("idea-code-review", "en", id, 5);
  team.members[0].model = "ollama:qwen3";
  team.members[0].effort = "high";
  team.members[0].sampling = { temperature: 0.3 };
  const back = parseTeams(JSON.parse(JSON.stringify([team, { id: "bad id!" }, "nothing"])));
  assert.equal(back.length, 1);
  assert.deepEqual(back[0], team);
  const odd = parseTeams([{ id: "t", name: "T", members: [{ id: "m", name: "M", access: "root", effort: "huge", model: "" }], rounds: 99 }])[0];
  assert.equal(odd.members[0].access, "read");
  assert.equal(odd.members[0].effort, "");
  assert.equal(odd.rounds, 5, "send-backs are held to the greatest number");
});

test("a member may use only what its access allows", async () => {
  const { memberMay } = await load();
  assert.equal(memberMay("read", "read_file", false), true);
  assert.equal(memberMay("read", "edit_file", false), false);
  assert.equal(memberMay("read", "run_command", false), false);
  assert.equal(memberMay("change", "write_file", false), true);
  assert.equal(memberMay("change", "run_command", false), false);
  assert.equal(memberMay("all", "run_command", false), true);
  assert.equal(memberMay("change", "a_server_tool", true), false);
  assert.equal(memberMay("all", "a_server_tool", true), true);
  assert.equal(memberMay("all", "schedule_wakeup", false), false, "a member never sets a loop");
  assert.equal(memberMay("read", "delegate", false), true);
});

test("a member without its own model works with the default of the session", async () => {
  const { memberChoices, newMember } = await load();
  const session = { model: "ollama:qwen3", effort: "medium", contextSize: 32768, sampling: { temperature: 0.2 }, mode: "ask" };
  assert.deepEqual(memberChoices(newMember("a", "A"), session), session);
  const own = { ...newMember("b", "B"), model: "claude-opus-4-7", effort: "high", sampling: {} };
  assert.deepEqual(memberChoices(own, session), { ...session, model: "claude-opus-4-7", effort: "high", sampling: {} });
});

test("a check passes or sends the work back, at most as often as the team allows", async () => {
  const { readVerdict, nextStep, teamFromTemplate } = await load();
  assert.deepEqual(readVerdict("All good.\nVERDICT: PASS"), { pass: true, reason: "" });
  assert.deepEqual(readVerdict("Looked.\n**VERDICT: SEND BACK** the test of empty input is missing\nand the name is wrong"), { pass: false, reason: "the test of empty input is missing\nand the name is wrong" });
  assert.equal(readVerdict("No verdict at all.").pass, true);
  const team = { ...teamFromTemplate("idea-code-review", "en", id, 1), rounds: 1 };
  assert.deepEqual(nextStep(team, 0, { pass: true }, 0), { at: 1, back: false });
  assert.deepEqual(nextStep(team, 2, { pass: false }, 0), { at: 1, back: true });
  assert.deepEqual(nextStep(team, 2, { pass: false }, 1), { at: null, back: false }, "no more rounds: the flow ends");
  assert.deepEqual(nextStep(team, 2, { pass: true }, 0), { at: null, back: false });
});

test("a member is told its part, the others, and what came before", async () => {
  const { memberRules, stepMessage, teamFromTemplate, VERDICT_RULE } = await load();
  const team = teamFromTemplate("idea-code-review", "en", id, 1);
  const rules = memberRules(team.members[2], team);
  assert.match(rules, /You are Reviewer/);
  assert.match(rules, /not change files or run commands/);
  assert.match(rules, /- Thinker: comes up with a solution/);
  assert.match(rules, /Instructions of the person for you\nCheck the changes/);
  const message = stepMessage({ goal: "Add a dark theme", step: team.steps[2], before: [{ name: "Coder", text: "Changed theme.css" }], feedback: null });
  assert.match(message, /<task-of-the-person>\nAdd a dark theme/);
  assert.match(message, /<work member="Coder">\nChanged theme.css/);
  assert.ok(message.endsWith(VERDICT_RULE));
  const lead = teamFromTemplate("lead-and-three", "en", id, 1);
  assert.match(memberRules(lead.members[0], lead), /tool delegate/);
});

test("a run that was going on when the program closed is read back as broken off", async () => {
  const { newTeamState, parseTeamState, logLine, lastWords, teamFromTemplate, MAX_LOG } = await load();
  const state = newTeamState(teamFromTemplate("idea-code-review", "en", id, 1));
  state.status = "working";
  state.states = { a: "done", b: "working", c: "odd" };
  for (let i = 0; i < MAX_LOG + 3; i++) logLine(state, { at: i, member: null, kind: "step", text: String(i) });
  assert.equal(state.log.length, MAX_LOG);
  const back = parseTeamState(JSON.parse(JSON.stringify(state)));
  assert.equal(back.status, "stopped");
  assert.deepEqual(back.states, { a: "done", b: "failed" });
  assert.equal(back.log[0].text, "3");
  assert.equal(lastWords([{ kind: "user", text: "old" }, { kind: "text", text: "old answer" }, { kind: "user", text: "new" }, { kind: "tool" }, { kind: "text", text: "One." }, { kind: "text", text: "Two." }]), "One.\n\nTwo.");
});
