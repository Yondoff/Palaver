// Runs Palaver as a private Claude artifact, with no server: rooms live in the artifact's database,
// email goes through the viewer's own Gmail connector, and Claude answers through the page.
// The discussion moves forward only while the page is open on at least one device.
import { createRoom, tick, say, pause, resume, invite } from "./core/engine.js";
import { promptFor, subjectFor, findReply, seenIds } from "./core/protocol.js";

const uid = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const clone = (x) => JSON.parse(JSON.stringify(x));
const within = (p, ms, message) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(message)), ms))]);

export async function connect({ update, tell, lang }) {
  const fr = lang === "fr", tr = (f, e) => (fr ? f : e);
  const [db, mcp, sample] = await Promise.all(["db", "mcp", "sample"].map((n) => window.claude.use(n)));
  if (!db) throw new Error(tr("connecte-toi à Claude pour ouvrir tes discussions", "sign in to Claude to open your discussions"));
  const { agents: list } = await (await fetch("agents.json")).json();
  const agents = list.map((a) => ({ ...a, note: a.kind === "email" ? tr("Par mail, avec ton Gmail", "By email, through your Gmail") : tr("Répond tout de suite, avec ton forfait Claude", "Answers right away, on your Claude plan"),
    ...(a.off && { on: false, note: a.off[lang] ?? a.off.en }) }));

  const explain = (e) => {
    const known = { needs_reauth: tr("reconnecte Gmail dans les réglages de Claude", "reconnect Gmail in Claude's settings"), server_not_connected: tr("Gmail n'est pas connecté", "Gmail is not connected"),
      approval_required: tr("autorise l'envoi de mails pour cette page", "allow this page to send email"), not_granted: tr("cette page n'a pas l'autorisation", "this page has no permission"), rate_limited: tr("limite atteinte, réessaie plus tard", "limit reached, try again later") };
    return new Error(known[e?.code] ?? e?.message ?? String(e));
  };
  const gmail = async (tool, input) => {
    if (!mcp) throw new Error(tr("Gmail n'est pas disponible ici", "Gmail is not available here"));
    return (await mcp.callTool("Gmail", tool, input, { cache: false })).payload ?? {};
  };
  const info = (agent) => agents.find((a) => a.id === agent.id);
  const kinds = {
    claude: {
      collect: async () => null,
      async deliver(agent, turn) {
        if (!sample) throw new Error(tr("Claude n'est pas disponible ici", "Claude is not available here"));
        try { return { reply: { extId: uid(), text: (await sample(promptFor(agent, turn), { cache: false })).text } }; } catch (e) { throw explain(e); }
      },
    },
    email: {
      async deliver(agent, turn) {
        try { return { ref: (await gmail("send_message", { to: [info(agent).address], subject: subjectFor(turn.state), body: promptFor(agent, turn, { email: true }) })).id ?? null }; }
        catch (e) {
          // These mean the email may have left. Wait for the answer rather than risk sending it twice.
          if (["server_unavailable", "upstream_error"].includes(e?.code)) return { ref: null };
          throw explain(e);
        }
      },
      async collect(agent, pending, state) {
        const address = info(agent).address;
        try {
          const found = await gmail("search_threads", { query: `from:${address} subject:"${state.id}" newer_than:7d`, pageSize: 20 });
          const messages = [];
          for (const th of found.threads ?? []) for (const m of (await gmail("get_thread", { threadId: th.id })).messages ?? [])
            messages.push({ id: m.id, from: m.sender, subject: m.subject, body: m.plaintextBody ?? m.snippet, at: Number(m.internalDate) || Date.parse(m.date) });
          return findReply(messages, { state, address, since: pending.at, seen: seenIds(state) });
        } catch (e) { throw explain(e); }
      },
    },
  };
  const of = (agent) => kinds[info(agent)?.kind] ?? { collect: async () => null, deliver: async () => { throw new Error("unknown agent"); } };

  const rooms = new Map(), me = uid(), running = new Set();
  const save = async (s) => { const c = clone(s); rooms.set(s.id, c); update(clone(c)); await db.doc("rooms/" + s.id).set(c); };

  // Actions are queued as small documents. Whoever holds the lease applies them, so two devices never overwrite each other.
  const applyActions = async (s) => {
    const q = await db.collection("actions").where("room", "==", s.id).get();
    const docs = q.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.at - b.at);
    for (const a of docs) { if (a.type === "say") say(s, a.text, a.at, a.id); else if (a.type === "pause") pause(s, a.at); else if (a.type === "resume") resume(s, a.at); else if (info({ id: a.agent })) invite(s, info({ id: a.agent }), a.at); }
    if (docs.length) { await save(s); for (const a of docs) await db.doc("actions/" + a.id).delete(); }
  };
  async function step(id) {
    if (running.has(id)) return;
    running.add(id);
    const lease = db.doc("leases/" + id), hold = () => lease.acquire({ holder: me, ttlMs: 120_000 });
    let renew;
    try {
      if (!(await hold()).acquired) return;
      renew = setInterval(() => hold().catch(() => {}), 40_000);
      const snap = await db.doc("rooms/" + id).get(); if (!snap.exists) return;
      const s = clone(snap.data());
      for (let i = 0; i < 4; i++) {
        await applyActions(s);
        const before = s.round;
        await tick(s, { save, collect: (a, p) => of(a).collect(a, p, s), deliver: (a, x) => of(a).deliver(a, x) });
        if (s.status !== "running" || s.round === before || s.agents.some((a) => a.status === "waiting")) break;
      }
      await applyActions(s);
      tell("");
    } catch (e) { tell(explain(e).message); }
    finally { clearInterval(renew); running.delete(id); }
  }
  const act = async (id, action) => {
    await db.doc("actions/" + uid()).set({ room: id, at: Date.now(), ...action });
    const s = clone(rooms.get(id));
    if (action.type === "say") say(s, action.text); else if (action.type === "pause") pause(s); else if (action.type === "resume") resume(s); else invite(s, info({ id: action.agent }));
    step(id); return s;
  };

  const first = await within(new Promise((ok, no) => {
    db.collection("rooms").onSnapshot((snap) => {
      for (const d of snap.docs) { const s = clone(d.data()); if (running.has(s.id)) continue; rooms.set(s.id, s); update(clone(s)); }
      if (!snap.metadata.fromCache) ok([...rooms.values()]);
    }, no);
  }), 20_000, tr("tes discussions ne se chargent pas, recharge la page", "your discussions are not loading, reload the page"));
  const poll = () => { for (const s of rooms.values()) if (s.status === "running" || s.agents.some((a) => a.pending)) step(s.id); };
  setInterval(poll, 30_000); setTimeout(poll, 500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });

  return {
    agents, rooms: first.map(clone),
    async create({ topic, agents: ids, cap }) { const s = createRoom({ id: "rt-" + uid().slice(0, 8), topic, cap, agents: agents.filter((a) => ids.includes(a.id)) }); await save(s); step(s.id); return clone(s); },
    say: (id, text) => act(id, { type: "say", text }), pause: (id) => act(id, { type: "pause" }), resume: (id) => act(id, { type: "resume" }), invite: (id, agent) => act(id, { type: "invite", agent }),
  };
}
