#!/usr/bin/env node
import { createServer } from "node:http";
import { readFile, writeFile, rename, mkdir, readdir, chmod, unlink } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { networkInterfaces, homedir } from "node:os";
import { join, dirname, extname, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRoom, tick, say, pause, resume, invite, release } from "../core/engine.js";
import { demoAgents, demoAdapter } from "../core/demo.js";
import { cleanPassword, looksLikeEmail, publicMail, MAIL_PRESETS } from "../core/mail.js";
import { commandAdapter } from "./adapters/command.js";
import { apiAdapter } from "./adapters/api.js";
import { emailAdapter, checkMailbox } from "./adapters/email.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const KINDS = { command: commandAdapter, api: apiAdapter, email: emailAdapter };
const digest = (s) => createHash("sha256").update(String(s)).digest();
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";

export async function start({ port = 4517, host = "127.0.0.1", home = process.env.PALAVER_HOME ?? join(homedir(), ".palaver"), pollMs = 15_000 } = {}) {
  await mkdir(join(home, "rooms"), { recursive: true, mode: 0o700 });
  const configFile = join(home, "config.json");
  const passwordFile = join(home, "mail-password");
  const keysFile = join(home, "keys.json");
  let config = existsSync(configFile) ? JSON.parse(await readFile(configFile, "utf8")) : { agents: [] };
  let keys = existsSync(keysFile) ? JSON.parse(await readFile(keysFile, "utf8")) : {};
  let demo = !config.agents?.length;
  let list = [];
  let adapters = new Map();

  const mailPassword = () => {
    if (existsSync(passwordFile)) return cleanPassword(readFileSync(passwordFile, "utf8"));
    return cleanPassword(process.env[config.mail?.passwordEnv ?? "PALAVER_MAIL_PASSWORD"] ?? "");
  };

  const rebuild = () => {
    demo = !config.agents?.length;
    list = (demo ? demoAgents() : config.agents).map((a) => ({ ...a, id: a.id ?? slug(a.name) }));
    if (new Set(list.map((a) => a.id)).size !== list.length) throw new Error("Two agents have the same name");
    adapters = new Map(list.map((a) => {
      const make = a.kind === "demo" ? demoAdapter : KINDS[a.kind];
      if (!make) throw new Error(`${a.name}: unknown kind "${a.kind}". Use command, api or email`);
      if (a.kind === "email") return [a.id, make(a, config.mail, process.env, { password: mailPassword })];
      if (a.kind === "api") return [a.id, make(a, process.env, keys)];
      return [a.id, make(a)];
    }));
  };
  rebuild();

  const savePrivate = async (file, body) => { await writeFile(file + ".tmp", body, { mode: 0o600 }); await rename(file + ".tmp", file); await chmod(file, 0o600); };
  const saveConfig = async () => { await savePrivate(configFile, JSON.stringify({ agents: config.agents ?? [], mail: config.mail ?? undefined }, null, 2) + "\n"); };
  const saveKeys = async () => { await savePrivate(keysFile, JSON.stringify(keys)); };

  const manageView = () => ({
    demo,
    mail: publicMail(config.mail),
    hasMailPassword: Boolean(mailPassword()),
    presets: MAIL_PRESETS,
    agents: (config.agents ?? []).map(({ id, name, kind, address, url, model, command, keyEnv }) => ({ id: id ?? slug(name), name, kind, address, url, model, command, keyEnv, hasKey: Boolean(keys[id ?? slug(name)]) })),
  });

  // The token lives in one private file. Every API call needs it, on this computer too.
  const tokenFile = join(home, "token");
  if (!existsSync(tokenFile)) await writeFile(tokenFile, randomBytes(24).toString("base64url"), { mode: 0o600 });
  await chmod(tokenFile, 0o600);
  const token = (await readFile(tokenFile, "utf8")).trim();

  const rooms = new Map();
  for (const f of await readdir(join(home, "rooms"))) if (f.endsWith(".json")) {
    const r = JSON.parse(await readFile(join(home, "rooms", f), "utf8")); rooms.set(r.id, r);
  }
  const listeners = new Set(), writing = new Map(), busy = new Set(), again = new Set();
  const save = (state) => {
    const body = JSON.stringify(state), file = join(home, "rooms", state.id + ".json");
    const job = (writing.get(state.id) ?? Promise.resolve()).then(async () => { await writeFile(file + ".tmp", body, { mode: 0o600 }); await rename(file + ".tmp", file); });
    writing.set(state.id, job.catch(() => {}));
    for (const res of listeners) res.write(`data: ${body}\n\n`);
    return job;
  };
  async function step(id) {
    if (busy.has(id)) { again.add(id); return; }
    busy.add(id);
    const state = rooms.get(id);
    const missing = { collect: async () => null, deliver: async () => { throw new Error("This agent is no longer in the config"); } };
    const of = (agent) => adapters.get(agent.id) ?? missing;
    try {
      do {
        again.delete(id);
        const before = state.round;
        await tick(state, { save, deliver: (a, t) => of(a).deliver(a, t), collect: (a, p) => of(a).collect(a, p, state) });
        if (state.status === "running" && state.round !== before && !state.agents.some((a) => a.status === "waiting")) again.add(id);
      } while (again.has(id));
    } catch (e) { console.error(`[${id}]`, e.message); } finally { busy.delete(id); }
  }
  const poll = setInterval(() => { for (const r of rooms.values()) if (r.status === "running" || r.agents.some((a) => a.pending)) step(r.id); }, pollMs);

  const send = (res, code, body, type = "application/json") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" }); res.end(type === "application/json" ? JSON.stringify(body) : body); };
  const readBody = async (req) => { let s = ""; for await (const c of req) { s += c; if (s.length > 100_000) throw Object.assign(new Error("Too long"), { code: 413 }); } return JSON.parse(s || "{}"); };

  const applyMail = (body) => {
    const user = String(body.user ?? "").trim();
    if (!looksLikeEmail(user)) throw new Error("Enter the mailbox address");
    const preset = MAIL_PRESETS[body.provider] ?? {};
    config.mail = {
      user, provider: body.provider && MAIL_PRESETS[body.provider] ? body.provider : "custom",
      imapHost: String(body.imapHost ?? preset.imapHost ?? "imap.gmail.com").trim(),
      imapPort: Number(body.imapPort ?? preset.imapPort) || 993,
      smtpHost: String(body.smtpHost ?? preset.smtpHost ?? "smtp.gmail.com").trim(),
      smtpPort: Number(body.smtpPort ?? preset.smtpPort) || 465,
      passwordEnv: config.mail?.passwordEnv ?? "PALAVER_MAIL_PASSWORD",
    };
  };

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x"), path = url.pathname;
      if (path.startsWith("/api/")) {
        const given = req.headers.authorization?.replace(/^Bearer /, "") ?? (path === "/api/events" ? url.searchParams.get("token") : "") ?? "";
        if (!timingSafeEqual(digest(given), digest(token))) return send(res, 401, { error: "Wrong or missing token" });
        if (path === "/api/state") return send(res, 200, { demo, agents: list.map(({ id, name, kind, address, model }) => ({ id, name, kind, note: kind === "email" ? address : model })), rooms: [...rooms.values()] });
        if (path === "/api/manage" && req.method === "GET") return send(res, 200, manageView());
        if (path === "/api/events") { res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }); res.write(": ok\n\n"); listeners.add(res); req.on("close", () => listeners.delete(res)); return; }
        if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
        const body = await readBody(req);
        if (path === "/api/mail") {
          applyMail(body);
          if (body.password) await savePrivate(passwordFile, cleanPassword(body.password));
          await saveConfig(); rebuild();
          return send(res, 200, manageView());
        }
        if (path === "/api/mail/check") {
          applyMail({ ...config.mail, ...body, user: body.user ?? config.mail?.user });
          const password = body.password ? cleanPassword(body.password) : mailPassword();
          await checkMailbox(config.mail, password);
          return send(res, 200, { ok: true });
        }
        if (path === "/api/mail/remove") {
          delete config.mail; if (existsSync(passwordFile)) await unlink(passwordFile);
          await saveConfig(); rebuild();
          return send(res, 200, manageView());
        }
        if (path === "/api/models") {
          const url = String(body.url ?? "").trim().replace(/\/+$/, "");
          const key = String(body.key ?? "");
          if (!/^https?:\/\/[^/]+/.test(url) || !key) throw new Error("A service address and a key are required");
          const host = new URL(url).host;
          const headers = host === "api.anthropic.com"
            ? { "x-api-key": key, "anthropic-version": "2023-06-01", authorization: "Bearer " + key }
            : { authorization: "Bearer " + key };
          const res = await fetch(url + "/models", { headers });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error?.message ?? `${host} answered ${res.status}`);
          return send(res, 200, { models: (data.data ?? []).map((m) => String(m.id).replace(/^models\//, "")).filter((m) => !/embed|whisper|tts|image|audio|moderation|realtime|transcribe|guard/i.test(m)).sort().reverse() });
        }
        if (path === "/api/agents") {
          const name = String(body.name ?? "").trim();
          if (!name) throw new Error("A name is required");
          if ((config.agents ?? []).some((a) => a.name.toLowerCase() === name.toLowerCase())) throw new Error("Two agents have the same name");
          const id = slug(name) + "-" + randomBytes(2).toString("hex");
          let agent;
          if (body.kind === "email") {
            const address = String(body.address ?? "").trim();
            if (!looksLikeEmail(address)) throw new Error("Enter the agent's email address");
            if (!config.mail?.user) throw new Error("Connect your mailbox first");
            agent = { id, name, kind: "email", address };
          } else if (body.kind === "api") {
            const url = String(body.url ?? "").trim().replace(/\/+$/, "");
            if (!/^https?:\/\/[^/]+/.test(url)) throw new Error("The address must start with https://");
            agent = { id, name, kind: "api", url, model: String(body.model ?? "").trim() };
            if (!agent.model) throw new Error("A model is required");
            if (body.key) { keys[id] = String(body.key); await saveKeys(); }
            else if (body.keyEnv) agent.keyEnv = String(body.keyEnv).trim();
          } else throw new Error("Use kind email or api");
          config.agents = [...(config.agents ?? []), agent];
          await saveConfig(); rebuild();
          return send(res, 201, manageView());
        }
        if (path === "/api/agents/remove") {
          const id = String(body.id ?? "");
          config.agents = (config.agents ?? []).filter((a) => (a.id ?? slug(a.name)) !== id);
          if (keys[id]) { delete keys[id]; await saveKeys(); }
          await saveConfig(); rebuild();
          return send(res, 200, manageView());
        }
        if (path === "/api/rooms") {
          const chosen = list.filter((a) => !body.agents || body.agents.includes(a.id));
          const state = createRoom({ id: "rt-" + randomBytes(4).toString("hex"), topic: String(body.topic ?? ""), agents: chosen, cap: body.cap });
          rooms.set(state.id, state); await save(state); step(state.id); return send(res, 201, state);
        }
        const [, id, action] = path.match(/^\/api\/rooms\/([\w-]+)\/(say|pause|resume|invite)$/) ?? [];
        const state = rooms.get(id);
        if (!state) return send(res, 404, { error: "Not found" });
        if (action === "say") say(state, String(body.text ?? "")); else if (action === "pause") pause(state); else if (action === "resume") resume(state);
        else { const a = list.find((x) => x.id === body.agent); if (!a) return send(res, 404, { error: "Unknown agent" }); invite(state, a); }
        await save(state); if (action !== "pause") step(id);
        return send(res, 200, state);
      }
      const rel = normalize(decodeURIComponent(path === "/" ? "/index.html" : path));
      const base = rel.startsWith(sep + "core" + sep) ? ROOT : join(ROOT, "web");
      const file = join(base, rel);
      if (!file.startsWith(base + sep) || !TYPES[extname(file)] || !existsSync(file)) return send(res, 404, "Not found", "text/plain");
      send(res, 200, await readFile(file), TYPES[extname(file)]);
    } catch (e) { if (!res.headersSent) send(res, e.code === 413 ? 413 : 400, { error: e.message }); else res.end(); }
  });
  await new Promise((ok, no) => { server.once("error", no); server.listen(port, host, ok); });
  const real = server.address().port;
  const lan = Object.values(networkInterfaces()).flat().find((i) => i?.family === "IPv4" && !i.internal)?.address;
  for (const r of rooms.values()) { release(r, (a) => list.find((x) => x.id === a.id)?.kind !== "email"); if (r.status === "running") step(r.id); }
  return { url: `http://127.0.0.1:${real}/#${token}`, phoneUrl: host === "0.0.0.0" && lan ? `http://${lan}:${real}/#${token}` : null, get demo() { return demo; }, home, token,
    close: () => new Promise((r) => { clearInterval(poll); for (const l of listeners) l.end(); server.close(r); server.closeAllConnections(); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lan = process.argv.includes("--lan");
  const app = await start({ host: lan ? "0.0.0.0" : "127.0.0.1", port: Number(process.env.PORT) || 4517 });
  console.log(`Palaver is running${app.demo ? " with demo agents" : ""}.\n  This computer: ${app.url}`);
  console.log(app.phoneUrl ? `  Your phone (same Wi-Fi): ${app.phoneUrl}` : "  Add --lan to open it on your phone.");
  if (app.demo) console.log(`  Open My AIs to connect a mailbox or add an API key. You can also copy config.example.json to ${join(app.home, "config.json")}`);
}
