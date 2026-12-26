import test from "node:test";
import assert from "node:assert/strict";
import { createRoom, tick, say, pause, resume, invite, isPass } from "../core/engine.js";
import { promptFor, stripQuoted, findReply, subjectFor } from "../core/protocol.js";

const agents = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
const room = (o = {}) => createRoom({ id: "r1", topic: "Tea or coffee?", agents, now: 0, ...o });
const instant = (fn) => { let n = 0; const sent = []; return { sent, save: async () => {}, collect: async () => null, now: () => ++n,
  deliver: async (agent, turn) => { sent.push([agent.id, turn.round, turn.news.map((m) => m.from)]); return { reply: { extId: `${agent.id}-${turn.round}`, text: fn(agent, turn) } }; } }; };
const run = async (s, d, max = 300) => { let i = 0; while (s.status === "running" && i++ < max) await tick(s, d); return s; };

test("ends by itself when everyone passes", async () => {
  const d = instant((a, t) => (t.round === 1 ? `idea from ${a.id}` : "PASS"));
  const s = await run(room(), d);
  assert.equal(s.status, "done"); assert.equal(s.endReason, "settled"); assert.equal(s.round, 2);
  assert.deepEqual(d.sent.slice(2), [["a", 2, ["b"]], ["b", 2, ["a"]]]);
});
test("agents keep talking to each other without the human, until the cap", async () => {
  const s = await run(room({ cap: 5 }), instant((a, t) => "more " + t.round));
  assert.equal(s.status, "capped"); assert.equal(s.round, 5);
  assert.equal(s.messages.filter((m) => m.from !== "human").length, 10);
});
test("a message after the cap gives one new set of rounds", async () => {
  const d = instant(() => "more"); const s = await run(room({ cap: 2 }), d);
  say(s, "go on"); await run(s, d);
  assert.equal(s.round, 4); assert.equal(s.status, "capped");
});
test("pause sends nothing, but still shows an answer that was already asked for", async () => {
  let ready = false; const sent = [];
  const d = { save: async () => {}, now: () => 1, deliver: async (a) => { sent.push(a.id); return { ref: a.id }; },
    collect: async (a) => (ready ? { extId: "x" + a.id, text: "hello" } : null) };
  const s = room(); await tick(s, d); assert.equal(sent.length, 2);
  pause(s); ready = true;
  for (let i = 0; i < 10; i++) await tick(s, d);
  assert.equal(sent.length, 2); assert.equal(s.messages.length, 3);
  resume(s); await tick(s, d); assert.equal(sent.length, 4);
});
test("the same reply is never shown twice", async () => {
  const d = { save: async () => {}, now: () => 1, deliver: async () => ({ ref: 1 }), collect: async (a) => ({ extId: "same-" + a.id, text: "hi" }) };
  const s = room(); await tick(s, d); await tick(s, d); await tick(s, d); await tick(s, d);
  assert.equal(s.messages.filter((m) => m.extId === "same-a").length, 1);
});
test("a crash during a send does not send again", async () => {
  let saved; const s = room();
  const d = { save: async (x) => { saved = structuredClone(x); }, now: () => 5, collect: async () => null, deliver: () => new Promise(() => {}) };
  tick(s, d); await new Promise((r) => setTimeout(r, 10));
  let sends = 0; await tick(saved, { ...d, deliver: async () => { sends++; return { ref: 1 }; } });
  assert.equal(sends, 0); assert.ok(saved.agents.every((a) => a.pending.queued));
});
test("a silent agent times out and the others go on; its late answer still arrives", async () => {
  let t = 0, late = false;
  const d = { save: async () => {}, now: () => t, collect: async (a) => (late ? { extId: "late", text: "sorry, late" } : null),
    deliver: async (a, turn) => (a.id === "b" ? { ref: 1 } : { reply: { extId: "a" + turn.round, text: turn.round < 2 ? "one" : "PASS" } }) };
  const s = room({ timeoutMs: 100 }); await tick(s, d); t = 500; await run(s, d);
  assert.equal(s.agents[1].status, "timeout"); assert.equal(s.status, "done");
  late = true; await run(Object.assign(s, { status: "running" }), d); assert.ok(s.messages.some((m) => m.text === "sorry, late"));
});
test("a late answer wakes a finished discussion so the others can react", async () => {
  let t = 0, late = false; const seen = [];
  const d = { save: async () => {}, now: () => t, collect: async (a) => (late && a.id === "b" ? { extId: "late", text: "wait" } : null),
    deliver: async (a, turn) => { if (a.id === "b") return { ref: 1 }; seen.push(turn.news.map((m) => m.text)); return { reply: { extId: "a" + seen.length, text: "PASS" } }; } };
  const s = room({ timeoutMs: 100 }); await tick(s, d); t = 500; await run(s, d); assert.equal(s.status, "done");
  late = true; await tick(s, d); assert.deepEqual(seen.at(-1), ["wait"]);
});
test("the human gets an answer at once while a slow agent is still writing", async () => {
  const sent = [];
  const d = { save: async () => {}, now: () => 1, collect: async () => null,
    deliver: async (a, turn) => { sent.push([a.id, turn.news.at(-1).text]); return a.id === "b" ? { ref: 1 } : { reply: { extId: "a" + sent.length, text: "answer" } }; } };
  const s = room(); await tick(s, d); say(s, "Where is Muse?", 2); await tick(s, d); await tick(s, d);
  assert.deepEqual(sent, [["a", "Tea or coffee?"], ["b", "Tea or coffee?"], ["a", "Where is Muse?"]]); assert.equal(s.round, 1);
});
test("someone invited later receives the whole discussion, once", async () => {
  const d = instant((a, t) => (t.round === 1 ? "idea " + a.id : "PASS")); const s = await run(room(), d);
  invite(s, { id: "c", name: "C" }); invite(s, { id: "c", name: "C" }); await run(s, d);
  assert.equal(s.agents.length, 3); assert.deepEqual(d.sent.find((x) => x[0] === "c")[2], ["human", "a", "b"]); assert.equal(s.status, "done");
});
test("a failing agent shows its error and ends the room as unreachable", async () => {
  const s = await run(room(), { save: async () => {}, now: () => 1, collect: async () => null, deliver: async () => { throw new Error("no login"); } });
  assert.equal(s.endReason, "unreachable"); assert.equal(s.agents[0].error, "no login");
});
test("PASS is recognised, and a sentence with pass is not", () => {
  for (const t of ["PASS", "pass.", "**PASS**", " \n"]) assert.ok(isPass(t), t);
  for (const t of ["I pass on that, but coffee wins", "PASS\nOne more idea: tea"]) assert.ok(!isPass(t), t);
});
test("quoted text is removed in English and French", () => {
  assert.equal(stripQuoted("Coffee.\n\nOn Sat, Dec 26, 2026 at 11:00 X <x@y.z> wrote:\n> old"), "Coffee.");
  assert.equal(stripQuoted("Du thé.\n\nLe sam. 26 déc. 2026 à 11:00, X <x@y.z> a écrit :\n> vieux"), "Du thé.");
  assert.equal(stripQuoted("Le café est meilleur : voilà"), "Le café est meilleur : voilà");
});
test("only the agent's own address and this room's subject count as a reply", () => {
  const state = room(); const base = { subject: "Re: " + subjectFor(state), body: "ok", at: 10 };
  const q = { state, address: "a@x.ai", since: 0, seen: new Set() };
  assert.equal(findReply([{ ...base, id: "1", from: "evil@x.com" }], q), null);
  assert.equal(findReply([{ ...base, id: "1", from: '"a@x.ai" <evil@x.com>' }], q), null);
  assert.equal(findReply([{ ...base, id: "2", from: "a@x.ai", subject: "Re: other" }], q), null);
  assert.equal(findReply([{ ...base, id: "3", from: "A <A@x.ai>" }], q).extId, "3");
});
test("the last round asks for a conclusion", () => {
  const s = room(); assert.match(promptFor(s.agents[0], { state: s, news: s.messages, round: 1, last: true }), /last round/);
});
