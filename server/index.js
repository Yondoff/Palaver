#!/usr/bin/env node
import { createServer } from "node:http";
import { readFile, writeFile, rename, mkdir, readdir, chmod } from "node:fs/promises";
import { existsSync } from "node:fs";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { networkInterfaces, homedir } from "node:os";
import { join, dirname, extname, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRoom, tick, say, pause, resume, invite } from "../core/engine.js";
import { commandAdapter } from "./adapters/command.js";
import { apiAdapter } from "./adapters/api.js";
import { emailAdapter } from "./adapters/email.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const KINDS = { command: commandAdapter, api: apiAdapter, email: emailAdapter };
const digest = (s) => createHash("sha256").update(String(s)).digest();

/** Three pretend agents, so the app can be tried with no account at all. They are labelled as a demo. */
function demoAgents() {
  const lines = {
    optimist: ["Start small: one feature, ten people, one week. If three of them come back, continue.", "Agreed on the price test. I would run it on day five, once they have used it twice."],
    skeptic: ["Ten friends will be polite. Ask for one euro instead: only paying people tell the truth.", null],
    builder: ["Both work together: build the one feature by hand first, charge one euro, automate nothing.", null],
  };
  return Object.entries(lines).map(([id, said]) => ({ id, name: id[0].toUpperCase() + id.slice(1), kind: "demo", said }));
}
const demoAdapter = (cfg) => ({ collect: async () => null, deliver: async (_a, turn) => {
  await new Promise((r) => setTimeout(r, 700 + Math.random() * 1600));
  return { reply: { extId: randomBytes(8).toString("hex"), text: cfg.said[turn.round - 1] ?? "PASS" } };
} });

export async function start({ port = 4517, host = "127.0.0.1", home = process.env.PALAVER_HOME ?? join(homedir(), ".palaver"), pollMs = 15_000 } = {}) {
  await mkdir(join(home, "rooms"), { recursive: true, mode: 0o700 });
  const configFile = join(home, "config.json");
  const config = existsSync(configFile) ? JSON.parse(await readFile(configFile, "utf8")) : { agents: [] };
  const demo = !config.agents?.length;
  const list = (demo ? demoAgents() : config.agents).map((a) => ({ ...a, id: a.id ?? a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") }));
  if (new Set(list.map((a) => a.id)).size !== list.length) throw new Error("Two agents have the same name");
  const adapters = new Map(list.map((a) => {
    const make = a.kind === "demo" ? demoAdapter : KINDS[a.kind];
    if (!make) throw new Error(`${a.name}: unknown kind "${a.kind}". Use command, api or email`);
    return [a.id, make(a, config.mail)];
  }));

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
    "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'" }); res.end(type === "application/json" ? JSON.stringify(body) : body); };
  const readBody = async (req) => { let s = ""; for await (const c of req) { s += c; if (s.length > 100_000) throw Object.assign(new Error("Too long"), { code: 413 }); } return JSON.parse(s || "{}"); };

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x"), path = url.pathname;
      if (path.startsWith("/api/")) {
        const given = req.headers.authorization?.replace(/^Bearer /, "") ?? (path === "/api/events" ? url.searchParams.get("token") : "") ?? "";
        if (!timingSafeEqual(digest(given), digest(token))) return send(res, 401, { error: "Wrong or missing token" });
        if (path === "/api/state") return send(res, 200, { demo, agents: list.map(({ id, name, kind }) => ({ id, name, kind })), rooms: [...rooms.values()] });
        if (path === "/api/events") { res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }); res.write(": ok\n\n"); listeners.add(res); req.on("close", () => listeners.delete(res)); return; }
        if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
        const body = await readBody(req);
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
  for (const r of rooms.values()) if (r.status === "running") step(r.id);
  return { url: `http://127.0.0.1:${real}/#${token}`, phoneUrl: host === "0.0.0.0" && lan ? `http://${lan}:${real}/#${token}` : null, demo, home, token,
    close: () => new Promise((r) => { clearInterval(poll); for (const l of listeners) l.end(); server.close(r); server.closeAllConnections(); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lan = process.argv.includes("--lan");
  const app = await start({ host: lan ? "0.0.0.0" : "127.0.0.1", port: Number(process.env.PORT) || 4517 });
  console.log(`Palaver is running${app.demo ? " with demo agents" : ""}.\n  This computer: ${app.url}`);
  console.log(app.phoneUrl ? `  Your phone (same Wi-Fi): ${app.phoneUrl}` : "  Add --lan to open it on your phone.");
  if (app.demo) console.log(`  To use your own AIs: copy config.example.json to ${join(app.home, "config.json")}`);
}
