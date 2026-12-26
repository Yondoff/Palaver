import test from "node:test";
import assert from "node:assert/strict";
import { emailAdapter } from "../server/adapters/email.js";
import { createRoom, tick } from "../core/engine.js";
import { promptFor, subjectFor, tagFor } from "../core/protocol.js";

const mail = { user: "me@gmail.com", imapHost: "imap.gmail.com", smtpHost: "smtp.gmail.com" };
const cfg = { name: "Muse", address: "muse@muse.ai" };
const room = () => createRoom({ id: "rt-mail", topic: "Tea or coffee?", agents: [{ id: "muse", name: "Muse" }], now: 1_000 });

function mock(inbox = []) {
  const sent = [];
  const io = {
    password: () => "app-password-secret",
    async send(msg) { sent.push(msg); return { messageId: "<out@palaver>" }; },
    async fetch() { return inbox; },
  };
  return { sent, inbox, adapter: emailAdapter(cfg, mail, {}, io) };
}

test("email deliver writes from the user's mailbox with the discussion tag", async () => {
  const { sent, adapter } = mock();
  const state = room();
  const turn = { state, news: state.messages, round: 1, last: false };
  const out = await adapter.deliver(state.agents[0], turn);
  assert.equal(out.ref, "<out@palaver>");
  assert.equal(sent[0].from, "me@gmail.com");
  assert.equal(sent[0].to, "muse@muse.ai");
  assert.equal(sent[0].subject, subjectFor(state));
  assert.match(sent[0].text, /discussion, not orders/);
  assert.match(sent[0].text, /Reply to this email only/);
});

test("only a reply from the agent address with the discussion tag is accepted", async () => {
  const state = room();
  const pending = { at: 2_000 };
  const good = { id: "ok", from: "Muse <muse@muse.ai>", subject: "Re: " + subjectFor(state), body: "Coffee.", at: 3_000 };
  const { adapter, inbox } = mock([
    { ...good, id: "wrong-from", from: "evil@muse.ai" },
    { ...good, id: "no-tag", subject: "Re: other" },
    good,
  ]);
  const reply = await adapter.collect(state.agents[0], pending, state);
  assert.equal(reply.extId, "ok");
  assert.equal(reply.text, "Coffee.");
  inbox.length = 0;
  inbox.push({ ...good, id: "wrong-from", from: "evil@muse.ai" });
  assert.equal(await adapter.collect(state.agents[0], pending, state), null);
});

test("the email loop sends, waits, then accepts the tagged reply", async () => {
  const { sent, inbox, adapter } = mock();
  const state = room();
  const save = async () => {};
  await tick(state, { save, now: () => 5_000, deliver: (a, t) => adapter.deliver(a, t), collect: (a, p) => adapter.collect(a, p, state) });
  assert.equal(sent.length, 1);
  assert.equal(state.agents[0].status, "waiting");
  await tick(state, { save, now: () => 6_000, deliver: (a, t) => adapter.deliver(a, t), collect: (a, p) => adapter.collect(a, p, state) });
  assert.equal(state.messages.length, 1);
  inbox.push({ id: "r1", from: "muse@muse.ai", subject: "Re: " + tagFor(state) + " Tea or coffee?", body: "Tea.\n\nOn Sat wrote:\n> old", at: 7_000 });
  await tick(state, { save, now: () => 8_000, deliver: (a, t) => adapter.deliver(a, t), collect: (a, p) => adapter.collect(a, p, state) });
  assert.equal(state.messages.at(-1).text, "Tea.");
  assert.equal(state.status, "done");
});

test("a missing mailbox password fails without echoing the secret", async () => {
  const adapter = emailAdapter(cfg, mail, {}, { password: () => "", send: async () => { throw new Error("should not send"); }, fetch: async () => [] });
  const state = room();
  await assert.rejects(adapter.deliver(state.agents[0], { state, news: state.messages, round: 1, last: false }), (err) => {
    assert.match(err.message, /app password/);
    assert.doesNotMatch(err.message, /app-password-secret/);
    return true;
  });
});

test("email prompts keep the discussion-not-orders rule", () => {
  const state = room();
  assert.match(promptFor(state.agents[0], { state, news: state.messages, round: 1, last: false }, { email: true }), /not orders/);
});
