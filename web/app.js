import { t, lang } from "./text.js";
import { face, indexOf, moodOf, COLORS } from "./faces.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const rooms = new Map();
let backend, agents = [], current = null, drawn = null;

document.documentElement.lang = lang;
for (const [id, key] of Object.entries({ new: "newLong", new2: "newLong", sheetTitle: "newLong", emptyTitle: "emptyTitle", emptyText: "emptyText", ideasTitle: "ideasT", roomsTitle: "roomsT", topicLabel: "topic", whoLabel: "who", capLabel: "cap", capHelp: "capHelp", cancel: "cancel", start: "start", textLabel: "write" })) $(id).textContent = t[key];
$("text").placeholder = t.write; $("send").ariaLabel = t.send; $("back").ariaLabel = t.back;

const time = (ms) => new Date(ms).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
const at = (id) => indexOf(agents, id);
const paint = (n, id) => { const [c, ink] = COLORS[at(id)]; n.style.setProperty("--c", c); n.style.setProperty("--t", ink); return n; };
const shownRound = (r) => Math.max(0, r.round - r.extra);
const statusOf = (r) => `${r.round ? `${t.round} ${shownRound(r)} ${t.of} ${r.cap}, ` : ""}${t[r.status]}`;
const nameOf = (r, id) => (id === "human" ? t.you : r.agents.find((a) => a.id === id)?.name ?? id);

function drawList() {
  const all = [...rooms.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  $("rooms").replaceChildren(...(all.length ? all.map((r) => {
    const b = el("button", "card " + r.status), row = el("div", "row"), faces = el("div", "stack"), last = r.messages.findLast((m) => m.kind === "msg" && m.from !== "human");
    b.type = "button"; faces.append(...r.agents.map((a) => face(at(a.id), moodOf(a.status))));
    row.append(faces, el("span", "tag", t[r.status].split(",")[0]));
    b.append(row, el("b", "", r.topic), el("span", "last", last ? `${nameOf(r, last.from)} : ${last.text}` : statusOf(r)));
    b.setAttribute("aria-current", r.id === current); b.onclick = () => open(r.id); return b;
  }) : [el("p", "none", t.none)]));
}
function message(r, m) {
  if (m.kind === "pass") { const p = el("p", "pass"); p.append(face(at(m.from), "sleep"), `${nameOf(r, m.from)} ${t.passes}`); return p; }
  const me = m.from === "human", box = el("article", "msg" + (me ? " me" : "")), head = el("header");
  head.append(el("b", "", nameOf(r, m.from)), " " + time(m.at));
  if (!me) { paint(box, m.from); box.append(face(at(m.from), "talk")); }
  box.append(head, el("div", "bubble", m.text)); return box;
}
const kindOf = (id) => agents.find((x) => x.id === id)?.kind;
const byMail = (a) => kindOf(a.id) === "email";
function typing(a) {
  const box = paint(el("article", "msg typing"), a.id), bubble = el("div", "bubble"), mailed = byMail(a) && !a.pending?.queued;
  if (mailed) bubble.textContent = t.mailedBubble; else bubble.append(el("i"), el("i"), el("i"));
  const head = el("header"); head.append(el("b", "", a.name), " " + (mailed ? time(a.pending.at) : ""));
  box.append(face(at(a.id), "think"), head, bubble); return box;
}
function drawRoom() {
  const r = rooms.get(current);
  $("empty").hidden = !!r; $("talk").hidden = !r; if (!r) return;
  $("topic").textContent = r.topic; $("state").textContent = statusOf(r);
  $("toggle").textContent = r.status === "paused" ? t.resume : t.pause; $("toggle").hidden = !["running", "paused"].includes(r.status);
  const steps = Math.min(r.cap, 40); $("bar").replaceChildren(...Array.from({ length: steps }, (_, i) => el("i", i < Math.round(shownRound(r) / r.cap * steps) ? "on" : "")));
  $("people").replaceChildren(...r.agents.map((a) => {
    const li = el("li", a.status); li.append(face(at(a.id), r.status === "paused" ? "sleep" : moodOf(a.status)), el("b", "", a.name),
      el("span", "", a.status === "waiting" ? (byMail(a) ? (a.pending?.queued ? t.queued : t.mail) : t.waiting) : t[a.status])); return li;
  }), ...agents.filter((a) => !r.agents.some((x) => x.id === a.id)).map((a) => {
    const li = el("li"), b = el("button", "invite"); b.type = "button"; b.append(face(at(a.id), "sleep"), el("b", "", a.name), el("span", "", "+ " + t.invite));
    b.onclick = () => attempt(async () => { b.disabled = true; update(await backend.invite(r.id, a.id)); }); li.append(b); return li;
  }));
  const bad = r.agents.filter((a) => a.error).map((a) => `${a.name} : ${a.error}`); $("problems").textContent = bad.join("\n"); $("problems").hidden = !bad.length;
  // Messages are only ever added, so the log is extended rather than rebuilt.
  const log = $("log"), stick = drawn?.id !== r.id || log.scrollHeight - log.scrollTop - log.clientHeight < 160;
  if (drawn?.id !== r.id || drawn.count > r.messages.length) { log.replaceChildren(); drawn = { id: r.id, count: 0, round: 0, fresh: true }; }
  for (const n of log.querySelectorAll(".end,.typing")) n.remove();
  for (const m of r.messages.slice(drawn.count)) {
    if (m.round > drawn.round && m.from !== "human") { drawn.round = m.round; const d = el("div", "round"); d.append(el("span", "", `${t.round} ${m.round}`)); log.append(d); }
    const n = message(r, m); if (!drawn.fresh) n.classList.add("enter"); log.append(n);
  }
  drawn.count = r.messages.length; drawn.fresh = false;
  if (r.status !== "paused") log.append(...r.agents.filter((a) => a.status === "waiting").map(typing));
  const end = { settled: [t.settledT, t.settled], cap: [t.capT, t.capD], unreachable: [t.unreachT, t.unreach] }[r.endReason];
  if (end) {
    const b = el("div", "end"), cast = el("div", "stack"), sums = el("div", "sums"), said = r.messages.filter((m) => m.kind === "msg").length;
    cast.append(...r.agents.map((a) => face(at(a.id), r.endReason === "unreachable" ? "sad" : "sleep")));
    for (const [n, label] of [[said, t.said], [r.round, t.rounds], [Math.max(1, Math.round((r.messages.at(-1).at - r.createdAt) / 60000)), t.mins]]) { const d = el("div"); d.append(el("strong", "", n), label); sums.append(d); }
    b.append(cast, el("b", "", end[0]), el("p", "", end[1]), sums); log.append(b);
  }
  if (stick) log.scrollTop = log.scrollHeight;
}
function open(id) { current = id; $("app").dataset.view = id ? "room" : "list"; drawList(); drawRoom(); }
function update(r) { rooms.set(r.id, r); drawList(); if (r.id === current) drawRoom(); }
function tell(text) { $("notice").textContent = text; $("notice").hidden = !text; }
const attempt = async (fn) => { try { return await fn(); } catch (e) { tell(t.failed + (e.message ?? e)); if (innerWidth <= 820) open(null); } };

function drawSeats() {
  const row = (mood) => agents.slice(0, 6).map((a, i) => { const li = el("li"); li.append(face(at(a.id), mood[i % mood.length]), el("b", "", a.name)); return li; });
  $("cast").replaceChildren(...row(["talk", "idle", "think"])); $("bigCast").replaceChildren(...row(["idle", "talk", "sleep"]));
}
$("ideas").replaceChildren(...t.ideas.map((x) => { const b = el("button", "", x); b.type = "button"; b.onclick = () => { newRoom(); $("newTopic").value = x; }; return b; }));
let opener;
function sheet(show) {
  $("sheet").dataset.state = show ? "open" : "closed"; $("app").inert = show;
  if (show) { opener = document.activeElement; setTimeout(() => $("newTopic").focus(), 60); } else opener?.focus();
}
function newRoom() {
  $("formError").textContent = "";
  $("who").replaceChildren(...agents.map((a) => {
    const l = el("label"), s = el("span", "", a.name), i = el("input"); i.type = "checkbox"; i.value = a.id; i.checked = a.on !== false;
    if (a.note) s.append(el("small", "", a.note)); l.append(face(at(a.id)), s, i); return l;
  }));
  sheet(true);
}
$("new").onclick = $("new2").onclick = newRoom;
$("cancel").onclick = () => sheet(false);
document.querySelector(".t-sheet-overlay").onclick = () => sheet(false);
addEventListener("keydown", (e) => { if (e.key === "Escape" && $("sheet").dataset.state === "open") sheet(false); });
document.querySelector(".t-sheet-panel").onsubmit = async (e) => {
  e.preventDefault();
  const chosen = [...$("who").querySelectorAll("input:checked")].map((i) => i.value);
  if (!chosen.length) { $("formError").textContent = t.needOne; return; }
  $("start").disabled = true;
  try { const r = await backend.create({ topic: $("newTopic").value, agents: chosen, cap: Number($("cap").value) }); $("newTopic").value = ""; sheet(false); update(r); open(r.id); }
  catch (err) { $("formError").textContent = t.failed + err.message; } finally { $("start").disabled = false; }
};
$("back").onclick = () => open(null);
$("toggle").onclick = () => attempt(async () => update(await backend[rooms.get(current).status === "paused" ? "resume" : "pause"](current)));
const grow = () => { const x = $("text"); x.style.height = "auto"; x.style.height = x.scrollHeight + 3 + "px"; };
$("text").oninput = grow;
$("text").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); $("compose").requestSubmit(); } };
$("compose").onsubmit = async (e) => {
  e.preventDefault(); const text = $("text").value.trim(), id = current; if (!text) return;
  $("send").disabled = true;
  try { update(await backend.say(id, text)); $("text").value = ""; grow(); } catch (err) { tell(t.failed + err.message); } finally { $("send").disabled = false; }
};

drawList();
try {
  const { connect } = await import(window.claude?.use ? "./backend-claude.js" : window.webkit?.messageHandlers?.palaver ? "./backend-app.js" : "./backend-server.js");
  backend = await connect({ update, tell, lang });
  agents = backend.agents; if (backend.demo) tell(backend.manage ? t.demoApp : t.demo);
  for (const r of backend.rooms) rooms.set(r.id, r);
  drawSeats(); drawList(); drawRoom();
  if (backend.manage) (await import("./manage.js")).setup({ manage: backend.manage, button: $("mine"), changed() { agents = backend.agents; tell(backend.demo ? (backend.manage.surface === "app" ? t.demoApp : t.demo) : ""); drawSeats(); drawList(); drawRoom(); } });
} catch (e) { tell(t.failed + e.message); for (const b of document.querySelectorAll("#new,#new2,#ideas button")) b.disabled = true; }
