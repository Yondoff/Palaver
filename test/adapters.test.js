import test from "node:test";
import assert from "node:assert/strict";
import { commandAdapter } from "../server/adapters/command.js";
import { createRoom } from "../core/engine.js";
const state = createRoom({ id: "r", topic: "Tea $(touch /tmp/no) or coffee?", agents: [{ id: "a", name: "A" }], now: 0 });
const turn = { state, news: state.messages, round: 1, last: false };
const ask = (command, extra) => commandAdapter({ name: "A", command, ...extra }).deliver(state.agents[0], turn);
test("a command receives the prompt on stdin, untouched by a shell", async () => {
  const { reply } = await ask([process.execPath, "-e", "process.stdin.pipe(process.stdout)"]);
  assert.match(reply.text, /Tea \$\(touch \/tmp\/no\) or coffee\?/);
});
test("a missing, failing or slow command gives a readable error", async () => {
  await assert.rejects(ask(["no-such-ai"]), /not installed/);
  await assert.rejects(ask([process.execPath, "-e", "console.error('not signed in');process.exit(1)"]), /not signed in/);
  await assert.rejects(ask([process.execPath, "-e", "setTimeout(()=>{},9e3)"], { timeoutMs: 200 }), /too long/);
});
