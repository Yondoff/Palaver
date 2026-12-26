// The "My AIs" sheet of the iPhone app: add an AI with its key, or remove one.
import { t } from "./text.js";
import { face, indexOf } from "./faces.js";

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function setup({ manage, button, changed }) {
  const byId = (id) => manage.providers.find((p) => p.id === id);
  const service = el("select", { id: "aiService" }, ...manage.providers.map((p) => el("option", { value: p.id }, p.id === "custom" ? t.address : p.name + (p.free ? ` (${t.free})` : ""))));
  const input = (id, props) => el("input", { id, autocomplete: "off", autocapitalize: "off", spellcheck: false, ...props });
  const url = input("aiUrl", { type: "url", placeholder: "https://…/v1" }), key = input("aiKey", { type: "password" }), name = input("aiName", { maxLength: 24, autocapitalize: "words" });
  const model = el("select", { id: "aiModel" }), link = el("a", { target: "_blank", rel: "noopener" }, t.getKey);
  const field = (label, control, ...more) => el("div", { className: "field" }, el("label", { htmlFor: control.id }, label), control, ...more);
  const urlField = field(t.address, url), modelField = field(t.model, model), nameField = field(t.name, name);
  const status = el("p", { className: "error" }), main = el("button", { type: "submit", className: "solid" }), list = el("ul", { className: "ais" });
  status.setAttribute("role", "status");
  const close = el("button", { type: "button", onclick: () => show(false) }, t.close);
  const panel = el("form", { className: "t-sheet-panel", tabIndex: -1 }, el("h2", { id: "aiTitle" }, t.mine), el("p", { className: "help" }, t.mineHelp), list,
    field(t.provider, service), urlField, field(t.key, key, link), modelField, nameField, status, el("div", { className: "actions" }, close, main));
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "aiTitle");
  const overlay = el("div", { className: "t-sheet-overlay", onclick: () => show(false) }), sheet = el("div", { className: "t-sheet" }, overlay, panel);
  sheet.dataset.state = "closed"; document.body.append(sheet);

  let checked = false;
  function reset() {
    const p = byId(service.value); checked = false;
    urlField.hidden = p.id !== "custom"; url.value = p.url; link.hidden = !p.keys; if (p.keys) link.href = p.keys;
    name.value = p.name; modelField.hidden = nameField.hidden = true; main.textContent = t.check; status.textContent = "";
  }
  function draw() {
    const mine = manage.list();
    list.replaceChildren(...mine.map((a) => el("li", {}, face(indexOf(mine, a.id)), el("div", {}, a.name, el("small", {}, a.model)),
      el("button", { type: "button", onclick: async () => { await manage.remove(a.id); draw(); changed(); } }, t.remove))));
  }
  function show(open) {
    sheet.dataset.state = open ? "open" : "closed"; document.getElementById("app").inert = open;
    if (open) { key.value = ""; reset(); draw(); setTimeout(() => panel.focus(), 60); } else { key.value = ""; button.focus(); }
  }
  service.onchange = () => { key.value = ""; reset(); };
  key.oninput = url.oninput = () => { if (checked) { checked = false; modelField.hidden = nameField.hidden = true; main.textContent = t.check; } };
  panel.onsubmit = async (e) => {
    e.preventDefault(); status.className = "error"; const p = byId(service.value);
    if (!key.value.trim() || !url.value.trim()) { status.textContent = t.key; return; }
    main.disabled = true;
    try {
      if (!checked) {
        status.textContent = t.checking;
        const models = await manage.models({ url: url.value.trim(), key: key.value.trim() });
        if (!models.length) throw new Error("0 " + t.model);
        model.replaceChildren(...models.map((m) => el("option", { value: m }, m)));
        model.value = models.find((m) => p.like.test(m)) ?? models[0];
        checked = true; modelField.hidden = nameField.hidden = false; main.textContent = t.save; status.textContent = t.keyOk; status.className = "good";
      } else {
        if (!name.value.trim()) { name.focus(); return; }
        await manage.add({ provider: p.id, name: name.value, url: url.value, model: model.value, key: key.value });
        key.value = ""; reset(); draw(); changed();
      }
    } catch (err) { status.textContent = t.failed + (err.message ?? err); } finally { main.disabled = false; }
  };
  button.textContent = t.mine; button.hidden = false; button.onclick = () => show(true);
}
