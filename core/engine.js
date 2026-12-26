// Palaver engine: runs one group discussion between several agents.
// Pure logic: no network, no DOM. The same file runs in the server and in the browser.
//
// deps = {
//   deliver(agent, turn) -> { reply } | { ref }   reply now, or a reference to collect later
//   collect(agent, pending) -> { extId, text, at } | null
//   save(state)                                    persist before and after every side effect
//   now()                                          milliseconds
// }

export const DEFAULTS = { cap: 20, timeoutMs: 45 * 60 * 1000 };

export function createRoom({ id, topic, agents, cap = DEFAULTS.cap, timeoutMs = DEFAULTS.timeoutMs, now = Date.now() }) {
  if (!topic?.trim()) throw new Error("A topic is required");
  if (!agents?.length) throw new Error("At least one agent is required");
  return {
    v: 1, id, topic: topic.trim(), cap: clampCap(cap), timeoutMs, createdAt: now, updatedAt: now,
    status: "running", endReason: null, round: 0, roundStart: 0, extra: 0, seq: 1,
    agents: agents.map((a) => ({ id: a.id, name: a.name, status: "idle", cursor: 0, pending: null, error: null })),
    messages: [{ id: "m1", from: "human", kind: "msg", text: topic.trim(), at: now, round: 0 }],
  };
}

export const clampCap = (n) => Math.min(100, Math.max(1, Math.round(Number(n)) || DEFAULTS.cap));

/** "PASS", "PASS.", "**pass**" and a leading PASS line with nothing after it all mean: nothing to add. */
export function isPass(text) {
  const bare = String(text ?? "").replace(/[*_`"'.!()\[\]\s]/g, "").toUpperCase();
  return bare === "" || bare === "PASS";
}

function push(state, msg) {
  if (msg.extId && state.messages.some((m) => m.extId === msg.extId)) return false;
  state.seq += 1;
  state.messages.push({ id: "m" + state.seq, ...msg });
  return true;
}

export function say(state, text, now = Date.now(), extId) {
  if (!text?.trim()) return state;
  if (!push(state, { from: "human", kind: "msg", text: text.trim(), at: now, round: state.round, ...(extId && { extId }) })) return state;
  // A human message reopens a finished discussion, and buys a fresh set of rounds after a cap.
  if (state.status === "capped") state.extra = state.round;
  if (state.status === "done" || state.status === "capped") { state.status = "running"; state.endReason = null; }
  state.updatedAt = now;
  return state;
}

/** Bring someone in during a discussion. They receive everything said so far. */
export function invite(state, agent, now = Date.now()) {
  if (state.agents.some((a) => a.id === agent.id)) return state;
  state.agents.push({ id: agent.id, name: agent.name, status: "idle", cursor: 0, pending: null, error: null });
  if (state.status === "capped") state.extra = state.round;
  if (state.status === "done" || state.status === "capped") { state.status = "running"; state.endReason = null; }
  state.updatedAt = now;
  return state;
}

export function pause(state, now = Date.now()) {
  if (state.status === "running") { state.status = "paused"; state.updatedAt = now; }
  return state;
}
export function resume(state, now = Date.now()) {
  if (state.status === "paused") { state.status = "running"; state.updatedAt = now; }
  return state;
}

/** After a restart: forget turns whose answer can no longer arrive, so they are asked again. Never use it for email. */
export function release(state, isLost) {
  for (const a of state.agents) if (a.pending && isLost(a)) { a.cursor = a.pending.from ?? 0; a.pending = null; a.status = "idle"; }
  return state;
}

export const roundsLeft = (s) => Math.max(0, s.cap - (s.round - s.extra));

function ingest(state, agent, reply, now) {
  const round = agent.pending?.round ?? state.round;
  const kind = isPass(reply.text) ? "pass" : "msg";
  push(state, { from: agent.id, kind, text: kind === "pass" ? "" : reply.text.trim(), at: reply.at ?? now, round, extId: reply.extId });
  agent.status = kind === "pass" ? "passed" : "replied";
  agent.pending = null;
  agent.error = null;
  // A late answer with something new in it wakes a discussion that ended without it.
  if (kind === "msg" && state.status === "done") { state.status = "running"; state.endReason = null; }
}

const unseen = (state, agent) =>
  state.messages.slice(agent.cursor).filter((m) => m.kind === "msg" && m.from !== agent.id);

/** One step. Safe to call as often as you like, but never twice at the same time for one room. */
export async function tick(state, deps) {
  const now = () => deps.now?.() ?? Date.now();

  // 1. Collect replies, even when paused: what was already asked for is still shown.
  for (const agent of state.agents) {
    if (!agent.pending) continue;
    try {
      const reply = await deps.collect(agent, agent.pending);
      if (reply) { ingest(state, agent, reply, now()); await deps.save(state); continue; }
      agent.error = null;
    } catch (e) { agent.error = String(e?.message ?? e).slice(0, 300); }
    if (agent.status === "waiting" && now() - agent.pending.at > state.timeoutMs) agent.status = "timeout";
  }

  if (state.status !== "running") { await deps.save(state); return state; }
  // While a slow agent is still writing, the others answer the human right away, without starting a new round.
  const waiting = state.agents.some((a) => a.status === "waiting");

  // 2. Is there anything left to discuss?
  const due = state.agents
    .filter((a) => !a.pending)
    .map((agent) => ({ agent, news: unseen(state, agent) }))
    .filter((d) => d.news.length && (!waiting || d.news.some((m) => m.from === "human")));
  if (waiting && !due.length) { await deps.save(state); return state; }
  if (!due.length) {
    const broken = state.agents.every((a) => a.status === "error" || a.status === "timeout");
    state.status = "done"; state.endReason = broken ? "unreachable" : "settled"; state.updatedAt = now();
    await deps.save(state); return state;
  }
  if (!waiting && roundsLeft(state) <= 0) {
    state.status = "capped"; state.endReason = "cap"; state.updatedAt = now();
    await deps.save(state); return state;
  }

  // 3. Next round. State is saved before each send, so a crash can never send the same turn twice.
  if (!waiting) state.round += 1;
  state.updatedAt = now();
  const end = state.messages.length;
  for (const { agent } of due) {
    agent.pending = { at: now(), round: state.round, ref: null, queued: true, from: agent.cursor };
    agent.cursor = end; agent.status = "waiting"; agent.error = null;
  }
  await deps.save(state);
  await Promise.all(due.map(async ({ agent, news }) => {
    try {
      const out = await deps.deliver(agent, { state, news, round: state.round, last: roundsLeft(state) === 0 });
      if (out?.reply) ingest(state, agent, out.reply, now());
      else agent.pending = { ...agent.pending, ref: out?.ref ?? null, queued: false };
    } catch (e) {
      agent.status = "error"; agent.pending = null; agent.error = String(e?.message ?? e).slice(0, 300);
    }
    await deps.save(state);
  }));
  return state;
}
