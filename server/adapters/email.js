// Agents that have their own email address. The human's mailbox carries the messages.
import { promptFor, subjectFor, tagFor, findReply, seenIds } from "../../core/protocol.js";
import { cleanPassword } from "../../core/mail.js";

export function emailAdapter(cfg, mail, env = process.env, io = {}) {
  if (!cfg.address) throw new Error(`${cfg.name}: "address" is required`);
  const secret = () => {
    const pass = cleanPassword(io.password?.() ?? env[mail?.passwordEnv ?? "PALAVER_MAIL_PASSWORD"] ?? "");
    if (!mail?.user) throw new Error(`${cfg.name}: connect a mailbox first`);
    if (!pass) throw new Error(`Set ${mail.passwordEnv ?? "PALAVER_MAIL_PASSWORD"} or save an app password in My AIs`);
    return { user: mail.user, pass };
  };
  const send = io.send ?? (async (msg) => {
    const { createTransport } = await import("nodemailer");
    const port = Number(mail.smtpPort) || 465;
    const smtp = createTransport({ host: mail.smtpHost ?? "smtp.gmail.com", port, secure: port === 465, auth: secret() });
    return smtp.sendMail(msg);
  });
  const fetchInbox = io.fetch ?? (async ({ address, tag, since }) => {
    const { ImapFlow } = await import("imapflow");
    const { simpleParser } = await import("mailparser");
    const port = Number(mail.imapPort) || 993;
    const imap = new ImapFlow({ host: mail.imapHost ?? "imap.gmail.com", port, secure: port === 993, auth: secret(), logger: false });
    await imap.connect();
    const lock = await imap.getMailboxLock("INBOX");
    try {
      const found = [];
      const query = { from: address, subject: tag, since };
      for await (const m of imap.fetch(query, { source: true, internalDate: true })) {
        const p = await simpleParser(m.source);
        found.push({ id: p.messageId ?? `uid-${m.uid}`, from: p.from?.value?.[0]?.address, subject: p.subject, body: p.text, at: +new Date(m.internalDate) });
      }
      return found;
    } finally { lock.release(); await imap.logout(); }
  });
  return {
    async deliver(agent, turn) {
      secret();
      const info = await send({ from: mail.user, to: cfg.address, subject: subjectFor(turn.state), text: promptFor(agent, turn, { email: true }) });
      return { ref: info.messageId };
    },
    async collect(agent, pending, state) {
      secret();
      const found = await fetchInbox({ address: cfg.address, tag: tagFor(state), since: new Date(pending.at - 86_400_000) });
      return findReply(found, { state, address: cfg.address, since: pending.at, seen: seenIds(state) });
    },
  };
}

export async function checkMailbox(mail, password) {
  const auth = { user: mail.user, pass: cleanPassword(password) };
  if (!auth.user || !auth.pass) throw new Error("A mailbox address and an app password are required");
  const { ImapFlow } = await import("imapflow");
  const { createTransport } = await import("nodemailer");
  const imapPort = Number(mail.imapPort) || 993, smtpPort = Number(mail.smtpPort) || 465;
  const imap = new ImapFlow({ host: mail.imapHost ?? "imap.gmail.com", port: imapPort, secure: imapPort === 993, auth, logger: false });
  try { await imap.connect(); } catch { throw new Error("The mailbox refused the password. For Gmail, use an app password."); }
  finally { try { await imap.logout(); } catch {} }
  const smtp = createTransport({ host: mail.smtpHost ?? "smtp.gmail.com", port: smtpPort, secure: smtpPort === 465, auth });
  try { await smtp.verify(); } catch { throw new Error("The mailbox refused the password. For Gmail, use an app password."); }
}
