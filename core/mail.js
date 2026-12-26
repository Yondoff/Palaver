// Mailbox presets and small checks shared by the iPhone app, the server and the tests.

export const MAIL_PRESETS = {
  gmail: { name: "Gmail", imapHost: "imap.gmail.com", imapPort: 993, smtpHost: "smtp.gmail.com", smtpPort: 465 },
  outlook: { name: "Outlook", imapHost: "outlook.office365.com", imapPort: 993, smtpHost: "smtp.office365.com", smtpPort: 587 },
  icloud: { name: "iCloud", imapHost: "imap.mail.me.com", imapPort: 993, smtpHost: "smtp.mail.me.com", smtpPort: 587 },
  yahoo: { name: "Yahoo", imapHost: "imap.mail.yahoo.com", imapPort: 993, smtpHost: "smtp.mail.yahoo.com", smtpPort: 465 },
};

export const cleanPassword = (s) => String(s ?? "").replace(/\s+/g, "");
export const looksLikeEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s ?? "").trim());

export function publicMail(mail) {
  if (!mail?.user) return null;
  return {
    user: mail.user,
    provider: mail.provider ?? "custom",
    imapHost: mail.imapHost ?? "imap.gmail.com",
    imapPort: Number(mail.imapPort) || 993,
    smtpHost: mail.smtpHost ?? "smtp.gmail.com",
    smtpPort: Number(mail.smtpPort) || 465,
  };
}
