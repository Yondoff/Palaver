import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { start } from "../server/index.js";

async function withApp(fn) {
  const home = await mkdtemp(join(tmpdir(), "palaver-"));
  const app = await start({ port: 0, home, pollMs: 60_000 });
  const call = async (path, body, method) => {
    const res = await fetch(app.url.replace(/\/#.*$/, "") + "/api/" + path, {
      method: method ?? (body ? "POST" : "GET"),
      headers: { authorization: "Bearer " + app.token, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };
  try { await fn({ app, home, call }); }
  finally { await app.close(); await rm(home, { recursive: true, force: true }); }
}

test("the UI can save a mailbox and an email agent without putting the password in config", async () => {
  await withApp(async ({ home, call }) => {
    const before = await call("state");
    assert.equal(before.data.demo, true);
    const saved = await call("mail", { user: "me@gmail.com", provider: "gmail", password: "abcd efgh ijkl mnop" });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.mail.user, "me@gmail.com");
    assert.equal(saved.data.hasMailPassword, true);
    assert.equal(JSON.stringify(saved.data).includes("abcd"), false);
    const added = await call("agents", { kind: "email", name: "Muse", address: "muse@muse.ai" });
    assert.equal(added.status, 201);
    assert.equal(added.data.agents[0].address, "muse@muse.ai");
    const state = await call("state");
    assert.equal(state.data.demo, false);
    assert.equal(state.data.agents[0].kind, "email");
    const config = JSON.parse(await readFile(join(home, "config.json"), "utf8"));
    assert.equal(config.mail.user, "me@gmail.com");
    assert.equal(JSON.stringify(config).includes("abcdefghijklmnop"), false);
    assert.equal((await readFile(join(home, "mail-password"), "utf8")).includes("abcdefghijklmnop"), true);
    const view = await call("manage");
    assert.equal(JSON.stringify(view.data).includes("abcdefghijklmnop"), false);
  });
});

test("an email agent and an API agent can both be listed for the same meeting", async () => {
  await withApp(async ({ call }) => {
    await call("mail", { user: "me@gmail.com", provider: "gmail", password: "secret-pass" });
    await call("agents", { kind: "email", name: "Muse", address: "muse@muse.ai" });
    await call("agents", { kind: "api", name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-flash", key: "k" });
    const state = await call("state");
    assert.deepEqual(state.data.agents.map((a) => a.kind).sort(), ["api", "email"]);
  });
});
