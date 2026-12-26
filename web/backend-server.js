// Talks to the Palaver server. The token arrives once in the address, after the #.
import { MAIL_PRESETS } from "./core/mail.js";

export const PROVIDERS = [
  { id: "gemini", name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", keys: "https://aistudio.google.com/apikey", free: true, like: /gemini-[\d.]+-flash$/ },
  { id: "groq", name: "Groq", url: "https://api.groq.com/openai/v1", keys: "https://console.groq.com/keys", free: true, like: /gpt-oss-120b/ },
  { id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1", keys: "https://openrouter.ai/keys", free: true, like: /:free$/ },
  { id: "grok", name: "Grok", url: "https://api.x.ai/v1", keys: "https://console.x.ai", like: /^grok-\d/ },
  { id: "claude", name: "Claude", url: "https://api.anthropic.com/v1", keys: "https://console.anthropic.com/settings/keys", like: /sonnet/ },
  { id: "openai", name: "ChatGPT", url: "https://api.openai.com/v1", keys: "https://platform.openai.com/api-keys", like: /^gpt-\d/ },
  { id: "deepseek", name: "DeepSeek", url: "https://api.deepseek.com/v1", keys: "https://platform.deepseek.com/api_keys", like: /chat/ },
  { id: "mistral", name: "Mistral", url: "https://api.mistral.ai/v1", keys: "https://console.mistral.ai/api-keys", like: /mistral-(medium|small)-latest/ },
  { id: "custom", name: "", url: "", keys: null, like: /./ },
];

export async function connect({ update, tell }) {
  const given = location.hash.slice(1);
  if (given) { localStorage.setItem("palaver-token", given); history.replaceState(null, "", location.pathname); }
  const token = given || localStorage.getItem("palaver-token") || "";
  const call = async (path, body, method) => {
    const res = await fetch("/api/" + path, { method: method ?? (body ? "POST" : "GET"), headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: body && JSON.stringify(body) });
    const data = await res.json(); if (!res.ok) throw new Error(data.error); return data;
  };
  const first = await call("state");
  let snap = await call("manage");
  const events = new EventSource("/api/events?token=" + encodeURIComponent(token));
  let lost = false;
  events.onmessage = (e) => update(JSON.parse(e.data));
  events.onerror = () => { lost = true; };
  events.onopen = async () => { if (lost) { lost = false; for (const r of (await call("state")).rooms) update(r); } };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const refresh = async () => { snap = await call("manage"); Object.assign(first, await call("state")); return snap; };
  return {
    get demo() { return first.demo; },
    get agents() { return first.agents; },
    rooms: first.rooms,
    create: (o) => call("rooms", o), say: (id, text) => call(`rooms/${id}/say`, { text }), pause: (id) => call(`rooms/${id}/pause`, {}), resume: (id) => call(`rooms/${id}/resume`, {}), invite: (id, agent) => call(`rooms/${id}/invite`, { agent }),
    manage: {
      surface: "server",
      providers: PROVIDERS,
      presets: MAIL_PRESETS,
      list: () => snap.agents,
      mail: () => snap.mail,
      hasMailPassword: async () => snap.hasMailPassword,
      async saveMail(next) { snap = await call("mail", next); await refresh(); },
      async checkMail(next) { await call("mail/check", next); },
      async models({ url, key }) { return (await call("models", { url, key })).models; },
      async add({ name, url, model, key }) { snap = await call("agents", { kind: "api", name, url, model, key }); await refresh(); },
      async addEmail({ name, address }) { snap = await call("agents", { kind: "email", name, address }); await refresh(); },
      async remove(id) { snap = await call("agents/remove", { id }); await refresh(); },
    },
  };
}
