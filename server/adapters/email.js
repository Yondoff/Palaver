// Agents that have their own email address. The human's mailbox carries the messages.
import { promptFor, subjectFor, tagFor, findReply, seenIds } from "../../core/protocol.js";

export function emailAdapter(cfg, mail, env = process.env) {
  if (!cfg.address) throw new Error(`${cfg.name}: "address" is required`);
  if (!mail?.user) throw new Error(`${cfg.name}: add a "mail" section to the config`);
  const auth = () => {
    const pass = env[mail.passwordEnv ?? "PALAVER_MAIL_PASSWORD"];
    if (!pass) throw new Error(`Set ${mail.passwordEnv ?? "PALAVER_MAIL_PASSWORD"} in the environment (an app password)`);
    return { user: mail.user, pass };
  };
  return {
    async deliver(agent, turn) {
      const { createTransport } = await import("nodemailer");
      const smtp = createTransport({ host: mail.smtpHost ?? "smtp.gmail.com", port: 465, secure: true, auth: auth() });
      const info = await smtp.sendMail({ from: mail.user, to: cfg.address, subject: subjectFor(turn.state), text: promptFor(agent, turn, { email: true }) });
      return { ref: info.messageId };
    },
    async collect(agent, pending, state) {
      const { ImapFlow } = await import("imapflow");
      const { simpleParser } = await import("mailparser");
      const imap = new ImapFlow({ host: mail.imapHost ?? "imap.gmail.com", port: 993, secure: true, auth: auth(), logger: false });
      await imap.connect();
      const lock = await imap.getMailboxLock("INBOX");
      try {
        const found = [];
        const query = { from: cfg.address, subject: tagFor(state), since: new Date(pending.at - 86_400_000) };
        for await (const m of imap.fetch(query, { source: true, internalDate: true })) {
          const p = await simpleParser(m.source);
          found.push({ id: p.messageId ?? `uid-${m.uid}`, from: p.from?.value?.[0]?.address, subject: p.subject, body: p.text, at: +new Date(m.internalDate) });
        }
        return findReply(found, { state, address: cfg.address, since: pending.at, seen: seenIds(state) });
      } finally { lock.release(); await imap.logout(); }
    },
  };
}
