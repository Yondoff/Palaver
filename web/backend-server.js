// Talks to the Palaver server. The token arrives once in the address, after the #.
export async function connect({ update, tell }) {
  const given = location.hash.slice(1);
  if (given) { localStorage.setItem("palaver-token", given); history.replaceState(null, "", location.pathname); }
  const token = given || localStorage.getItem("palaver-token") || "";
  const call = async (path, body) => {
    const res = await fetch("/api/" + path, { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: body && JSON.stringify(body) });
    const data = await res.json(); if (!res.ok) throw new Error(data.error); return data;
  };
  const first = await call("state");
  const events = new EventSource("/api/events?token=" + encodeURIComponent(token));
  let lost = false;
  events.onmessage = (e) => update(JSON.parse(e.data));
  events.onerror = () => { lost = true; };
  events.onopen = async () => { if (lost) { lost = false; for (const r of (await call("state")).rooms) update(r); } };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  return { ...first, create: (o) => call("rooms", o), say: (id, text) => call(`rooms/${id}/say`, { text }), pause: (id) => call(`rooms/${id}/pause`, {}), resume: (id) => call(`rooms/${id}/resume`, {}), invite: (id, agent) => call(`rooms/${id}/invite`, { agent }) };
}
