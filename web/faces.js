// The cast. Each agent gets a body and a colour, and its mood shows what it is doing right now.
const NS = "http://www.w3.org/2000/svg";
const BODIES = [
  "M32 4c16 0 27 11 27 28S48 60 32 60 5 49 5 32 16 4 32 4z",
  "M18 6h28c8 0 13 5 13 13v26c0 8-5 13-13 13H18c-8 0-13-5-13-13V19c0-8 5-13 13-13z",
  "M32 3c5 0 7 5 11 6s9-1 12 3 1 8 2 12 5 6 5 10-4 6-5 10 1 9-2 12-8 1-12 2-6 4-11 4-7-3-11-4-9 1-12-2-1-8-2-12-5-6-5-10 4-6 5-10-1-9 2-12 8-2 12-3 6-6 11-6z",
  "M32 4c5 0 8 3 11 8l15 28c5 10 0 19-11 19H17C6 59 1 50 6 40l15-28c3-5 6-8 11-8z",
  "M21 6h22c4 0 6 1 8 5l8 15c2 4 2 8 0 12l-8 15c-2 4-4 5-8 5H21c-4 0-6-1-8-5L5 38c-2-4-2-8 0-12l8-15c2-4 4-5 8-5z",
  "M32 5c7 0 9 6 14 8s12 1 13 8-4 9-4 14 5 9 2 15-10 3-15 5-6 5-10 5-5-3-10-5-12 1-15-5 2-10 2-15-5-7-4-14 8-6 13-8 7-8 14-8z",
];
export const COLORS = [["#ff6b4a", "#141412"], ["#3d6bff", "#fff"], ["#00a37f", "#141412"], ["#ff7ac6", "#141412"], ["#8a5cf0", "#fff"], ["#6fc6ff", "#141412"]];
export const indexOf = (agents, id) => { const i = agents.findIndex((a) => a.id === id); return (i < 0 ? [...id].reduce((n, c) => n + c.charCodeAt(0), 0) : i) % COLORS.length; };
export const moodOf = (status) => ({ waiting: "think", passed: "sleep", replied: "talk", error: "sad", timeout: "sad" })[status] ?? "idle";

export function face(i, mood = "idle", cls = "face") {
  const [body, ink] = COLORS[i], s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 64 64"); s.setAttribute("class", `${cls} ${mood}`); s.setAttribute("aria-hidden", "true");
  const add = (tag, attrs, parent = s) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); parent.append(n); return n; };
  add("path", { d: BODIES[i], fill: body });
  const y = i === 3 ? 38 : 30, line = { fill: "none", stroke: ink, "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round" };
  if (mood === "sleep") add("path", { d: `M19 ${y}q4 4 8 0M37 ${y}q4 4 8 0`, ...line });
  else {
    const eyes = add("g", { class: "eyes" });
    for (const x of [23, 41]) { add("circle", { cx: x, cy: y, r: 6.5, fill: "#fff" }, eyes); add("circle", { cx: x + (mood === "think" ? 1.5 : 0), cy: y + (mood === "think" ? -2.5 : .5), r: 3.2, fill: "#141412" }, eyes); }
  }
  const m = y + 13;
  if (mood === "talk") add("ellipse", { cx: 32, cy: m, rx: 5.5, ry: 4.5, fill: ink, class: "mouth" });
  else add("path", { d: { sleep: `M29 ${m}h6`, think: `M28 ${m}q3 -3 8 0`, sad: `M26 ${m + 2}q6 -6 12 0` }[mood] ?? `M25 ${m - 1}q7 6 14 0`, ...line });
  return s;
}
