// The iPhone app: no server. Swift keeps the data and the keys, and makes the network calls.
import { createRoom, tick, say, pause, resume, invite, release } from "./core/engine.js";
import { promptFor } from "./core/protocol.js";
import { demoAgents, demoAdapter } from "./core/demo.js";

const native = (message) => window.webkit.messageHandlers.palaver.postMessage(message);
const uid = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");
const clone = (x) => JSON.parse(JSON.stringify(x));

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

async function http(message) {
  const { status, body } = await native({ type: "http", ...message });
  let data; try { data = JSON.parse(body); } catch { data = null; }
  if (status < 200 || status > 299) {
    const e = Array.isArray(data) ? data[0]?.error : data?.error;
    throw new Error(`${status}: ${(typeof e === "string" ? e : e?.message) ?? data?.message ?? new URL(message.url).host}`);
  }
  if (!data) throw new Error("The service sent an unreadable answer");
  return data;
}

export async function connect({ update, tell }) {
  const doc = JSON.parse((await native({ type: "load" })) || "{}");
  let mine = doc.agents ?? [];
  const rooms = new Map((doc.rooms ?? []).map((r) => [r.id, release(r, () => true)]));
  const all = () => (mine.length ? mine : demoAgents());
  let writing = Promise.resolve();
  const persist = () => (writing = writing.catch(() => {}).then(() => native({ type: "save", text: JSON.stringify({ agents: mine, rooms: [...rooms.values()] }) })));
  const save = async (s) => { update(clone(s)); await persist(); };

  const api = (cfg) => ({
    collect: async () => null,
    async deliver(agent, turn) {
      const data = await http({ method: "POST", url: cfg.url + "/chat/completions", agent: cfg.id, body: JSON.stringify({ model: cfg.model, messages: [{ role: "user", content: promptFor(agent, turn) }] }) });
      const text = data.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim()) throw new Error("The model gave an empty answer");
      return { reply: { extId: uid(), text } };
    },
  });
  const gone = { collect: async () => null, deliver: async () => { throw new Error("This AI was removed"); } };
  const of = (agent) => { const c = mine.find((a) => a.id === agent.id) ?? demoAgents().find((a) => a.id === agent.id); return !c ? gone : c.kind === "demo" ? demoAdapter(c) : api(c); };

  const busy = new Set(), again = new Set();
  async function step(id) {
    if (busy.has(id)) { again.add(id); return; }
    busy.add(id);
    const s = rooms.get(id);
    try {
      do {
        again.delete(id);
        const { round, status } = s;
        await tick(s, { save, collect: (a, p) => of(a).collect(a, p), deliver: (a, x) => of(a).deliver(a, x) });
        if (s.status === "running" && (s.round !== round || status !== "running")) again.add(id);
      } while (again.has(id));
    } catch (e) { tell(e.message); } finally { busy.delete(id); }
  }
  const act = async (id, fn, go = true) => { const s = rooms.get(id); fn(s); await save(s); if (go) step(id); return clone(s); };
  for (const r of rooms.values()) if (r.status === "running") step(r.id);

  return {
    get agents() { return all().map((a) => ({ id: a.id, name: a.name, kind: a.kind, note: a.model })); },
    get demo() { return !mine.length; },
    rooms: [...rooms.values()].map(clone),
    async create({ topic, agents: ids, cap }) {
      const s = createRoom({ id: "rt-" + uid(), topic, cap, agents: all().filter((a) => ids.includes(a.id)) });
      rooms.set(s.id, s); await save(s); step(s.id); return clone(s);
    },
    say: (id, text) => act(id, (s) => say(s, text)), pause: (id) => act(id, pause, false), resume: (id) => act(id, resume),
    invite: (id, agent) => act(id, (s) => invite(s, all().find((a) => a.id === agent))),
    manage: {
      providers: PROVIDERS,
      list: () => mine.map((a) => ({ ...a })),
      async models({ url, key }) {
        const data = await http({ method: "GET", url: url.replace(/\/+$/, "") + "/models", key });
        return (data.data ?? []).map((m) => String(m.id).replace(/^models\//, "")).filter((m) => !/embed|whisper|tts|image|audio|moderation|realtime|transcribe|guard/i.test(m)).sort().reverse();
      },
      async add({ provider, name, url, model, key }) {
        url = url.trim().replace(/\/+$/, "");
        if (!/^https:\/\/[^/]+/.test(url)) throw new Error("https://…");
        const agent = { id: `${provider}-${uid().slice(0, 4)}`, name: name.trim(), kind: "api", url, model: model.trim() };
        await native({ type: "setKey", agent: agent.id, url, key: key.trim() });
        mine = [...mine, agent]; await persist();
      },
      async remove(id) { mine = mine.filter((a) => a.id !== id); await persist(); await native({ type: "deleteKey", agent: id }); },
    },
  };
}
