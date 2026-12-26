// The "My AIs" sheet: mailbox, email agents, and API-key agents.
import { t } from "./text.js";
import { face, indexOf } from "./faces.js";

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function setup({ manage, button, changed }) {
  const byId = (id) => manage.providers.find((p) => p.id === id);
  const input = (id, props) => el("input", { id, autocomplete: "off", autocapitalize: "off", spellcheck: false, ...props });
  const field = (label, control, ...more) => el("div", { className: "field" }, el("label", { htmlFor: control.id }, label), control, ...more);
  const status = el("p", { className: "error" }); status.setAttribute("role", "status");
  const list = el("ul", { className: "ais" });
  const close = el("button", { type: "button", onclick: () => show(false) }, t.close);

  const mailUser = input("mailUser", { type: "email", placeholder: "you@gmail.com" });
  const mailPass = input("mailPass", { type: "password" });
  const provider = el("select", { id: "mailProvider" }, ...Object.entries(manage.presets).map(([id, p]) => el("option", { value: id }, p.name)), el("option", { value: "custom" }, t.customMail));
  const imapHost = input("imapHost", {}), imapPort = input("imapPort", { type: "number", inputmode: "numeric" });
  const smtpHost = input("smtpHost", {}), smtpPort = input("smtpPort", { type: "number", inputmode: "numeric" });
  const gmailHelp = el("p", { className: "help" }, t.gmailHelp + " ", el("a", { href: "https://myaccount.google.com/apppasswords", target: "_blank", rel: "noopener" }, t.gmailLink));
  const mailStatus = el("p", { className: "help" });
  const checkMail = el("button", { type: "button" }, t.checkMail), saveMail = el("button", { type: "button", className: "solid" }, t.saveMail);
  const customMail = el("div", {}, field(t.imapHost, imapHost), field(t.imapPort, imapPort), field(t.smtpHost, smtpHost), field(t.smtpPort, smtpPort));
  const mailBox = el("section", { className: "pane" }, el("h3", {}, t.myEmail), el("p", { className: "help" }, t.myEmailHelp), mailStatus,
    field(t.mailProvider, provider), field(t.mailAddress, mailUser), field(t.appPassword, mailPass), gmailHelp, customMail,
    el("div", { className: "actions" }, checkMail, saveMail));

  const emailName = input("emailName", { maxLength: 24, autocapitalize: "words" });
  const emailAddress = input("emailAddress", { type: "email", placeholder: "agent@example.com" });
  const addEmail = el("button", { type: "button", className: "solid" }, t.addEmail);
  const emailBox = el("section", { className: "pane" }, el("h3", {}, t.emailAgent), el("p", { className: "help" }, t.emailAgentHelp),
    field(t.name, emailName), field(t.agentAddress, emailAddress), addEmail);

  const service = el("select", { id: "aiService" }, ...manage.providers.map((p) => el("option", { value: p.id }, p.id === "custom" ? t.address : p.name + (p.free ? ` (${t.free})` : ""))));
  const url = input("aiUrl", { type: "url", placeholder: "https://…/v1" }), key = input("aiKey", { type: "password" }), name = input("aiName", { maxLength: 24, autocapitalize: "words" });
  const model = el("select", { id: "aiModel" }), link = el("a", { target: "_blank", rel: "noopener" }, t.getKey);
  const urlField = field(t.address, url), modelField = field(t.model, model), nameField = field(t.name, name);
  const apiMain = el("button", { type: "button", className: "solid" }, t.check);
  const apiBox = el("section", { className: "pane" }, el("h3", {}, t.apiAgent), el("p", { className: "help" }, t.apiAgentHelp),
    field(t.provider, service), urlField, field(t.key, key, link), modelField, nameField, apiMain);

  const pickEmail = el("button", { type: "button", className: "choice" }, t.pathEmail, el("small", {}, t.pathEmailHelp));
  const pickApi = el("button", { type: "button", className: "choice" }, t.pathApi, el("small", {}, t.pathApiHelp));
  const choices = el("div", { className: "choices" }, pickEmail, pickApi);
  const panel = el("div", { className: "t-sheet-panel", tabIndex: -1 }, el("h2", { id: "aiTitle" }, t.mine), el("p", { className: "help" }, t.mineHelp),
    list, el("p", { className: "help" }, t.twoWays), choices, mailBox, emailBox, apiBox, status, el("div", { className: "actions" }, close));
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "aiTitle");
  const overlay = el("div", { className: "t-sheet-overlay", onclick: () => show(false) }), sheet = el("div", { className: "t-sheet" }, overlay, panel);
  sheet.dataset.state = "closed"; document.body.append(sheet);

  let checked = false, path = "email";
  function applyPreset() {
    const p = manage.presets[provider.value];
    customMail.hidden = !!p; gmailHelp.hidden = provider.value !== "gmail";
    if (p) { imapHost.value = p.imapHost; imapPort.value = p.imapPort; smtpHost.value = p.smtpHost; smtpPort.value = p.smtpPort; }
  }
  function mailPayload() {
    return { user: mailUser.value, provider: provider.value, password: mailPass.value, imapHost: imapHost.value, imapPort: Number(imapPort.value), smtpHost: smtpHost.value, smtpPort: Number(smtpPort.value) };
  }
  function resetApi() {
    const p = byId(service.value); checked = false;
    urlField.hidden = p.id !== "custom"; url.value = p.url; link.hidden = !p.keys; if (p.keys) link.href = p.keys;
    name.value = p.name; modelField.hidden = nameField.hidden = true; apiMain.textContent = t.check;
  }
  function showPath(next) {
    path = next;
    pickEmail.setAttribute("aria-pressed", path === "email"); pickApi.setAttribute("aria-pressed", path === "api");
    mailBox.hidden = emailBox.hidden = path !== "email"; apiBox.hidden = path !== "api";
  }
  async function draw() {
    const mine = manage.list();
    list.replaceChildren(...mine.map((a) => el("li", {}, face(indexOf(mine, a.id)), el("div", {}, a.name, el("small", {}, a.kind === "email" ? a.address : a.model || a.kind)),
      el("button", { type: "button", onclick: async () => { await manage.remove(a.id); await draw(); changed(); } }, t.remove))));
    const saved = manage.mail();
    mailStatus.textContent = saved?.user ? `${t.mailReady} ${saved.user}` : t.mailMissing;
    if (saved) { mailUser.value = saved.user; provider.value = saved.provider in manage.presets ? saved.provider : "custom"; applyPreset();
      imapHost.value = saved.imapHost; imapPort.value = saved.imapPort; smtpHost.value = saved.smtpHost; smtpPort.value = saved.smtpPort; }
  }
  function show(open) {
    sheet.dataset.state = open ? "open" : "closed"; document.getElementById("app").inert = open;
    if (open) { key.value = ""; mailPass.value = ""; resetApi(); applyPreset(); showPath(path); draw(); setTimeout(() => panel.focus(), 60); } else { key.value = ""; mailPass.value = ""; button.focus(); }
  }
  provider.onchange = applyPreset;
  pickEmail.onclick = () => showPath("email"); pickApi.onclick = () => showPath("api");
  service.onchange = () => { key.value = ""; resetApi(); };
  key.oninput = url.oninput = () => { if (checked) { checked = false; modelField.hidden = nameField.hidden = true; apiMain.textContent = t.check; } };
  const fail = (err) => { status.className = "error"; status.textContent = t.failed + (err.message ?? err); };
  checkMail.onclick = async () => {
    status.textContent = t.checkingMail; status.className = "help"; checkMail.disabled = true;
    try { await manage.checkMail(mailPayload()); status.textContent = t.mailOk; status.className = "good"; } catch (err) { fail(err); } finally { checkMail.disabled = false; }
  };
  saveMail.onclick = async () => {
    saveMail.disabled = true;
    try { await manage.saveMail(mailPayload()); mailPass.value = ""; status.textContent = t.mailSaved; status.className = "good"; await draw(); changed(); } catch (err) { fail(err); } finally { saveMail.disabled = false; }
  };
  addEmail.onclick = async () => {
    addEmail.disabled = true;
    try { await manage.addEmail({ name: emailName.value, address: emailAddress.value }); emailName.value = ""; emailAddress.value = ""; status.textContent = t.emailAdded; status.className = "good"; await draw(); changed(); } catch (err) { fail(err); } finally { addEmail.disabled = false; }
  };
  apiMain.onclick = async () => {
    status.className = "error"; const p = byId(service.value);
    if (!key.value.trim() || !url.value.trim()) { status.textContent = t.key; return; }
    apiMain.disabled = true;
    try {
      if (!checked) {
        status.textContent = t.checking;
        const models = await manage.models({ url: url.value.trim(), key: key.value.trim() });
        if (!models.length) throw new Error("0 " + t.model);
        model.replaceChildren(...models.map((m) => el("option", { value: m }, m)));
        model.value = models.find((m) => p.like.test(m)) ?? models[0];
        checked = true; modelField.hidden = nameField.hidden = false; apiMain.textContent = t.save; status.textContent = t.keyOk; status.className = "good";
      } else {
        if (!name.value.trim()) { name.focus(); return; }
        await manage.add({ provider: p.id, name: name.value, url: url.value, model: model.value, key: key.value });
        key.value = ""; resetApi(); await draw(); changed(); status.textContent = "";
      }
    } catch (err) { fail(err); } finally { apiMain.disabled = false; }
  };
  button.textContent = t.mine; button.hidden = false; button.onclick = () => show(true);
}
