// Support: a conversation with the administrators, for everybody — a guest (a forgotten password, no
// account yet), a signed-in person, and the administrators who answer. Outside the site it continues in
// WhatsApp or by e-mail, with the number of the conversation.
import { h, icon, field, errText, toast, ago, fmtDate, empty } from "../ui.js";
import { t } from "../i18n.js";
import { api, mode } from "../api.js";
import { S, go, act } from "../state.js";
import { showLink } from "./users.js";

const KEY = "iams.support";
/** Conversations of a guest in this browser: [{ id, no, token }]. */
const guestList = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
const guestToken = (id) => guestList().find((x) => x.id === id)?.token ?? null;
const call = (method, path, body, token) => api(method, path, body, token ? { "X-Support-Token": token } : undefined);

export async function support(route) {
  const id = route.params[0];
  if (mode.local) return h("div", { class: "page narrow" }, h("div", { class: "note info" }, t("sup.demo")));
  const conf = await api("GET", "support/conf").catch(() => ({}));
  const admin = S.me?.user?.kind === "admin" || !!S.me?.rights?.includes("support");
  if (id) return h("div", { class: `page${admin ? "" : " narrow"}` }, await threadView(id, conf, admin));
  if (admin) return inbox();
  const mine = S.me ? (await api("GET", "support/mine").catch(() => ({ items: [] }))).items : guestList();
  return h("div", { class: "page narrow" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.support")), h("p", { class: "sub" }, t("sup.sub")))),
    newForm(),
    elsewhere(conf),
    mine.length ? h("div", { class: "card stack" }, h("h2", {}, t("sup.mine")),
      h("div", { class: "list" }, mine.map((x) => h("a", { class: "list-item", href: `#/support/${x.id}` }, h("span", { class: "ic" }, icon("chat")),
        h("span", { class: "grow" }, h("div", { class: "t1" }, x.no), x.updatedAt ? h("div", { class: "t2" }, ago(x.updatedAt)) : null),
        x.status ? statusBadge(x.status) : null)))) : null);
}

const statusBadge = (s) => h("span", { class: `badge ${s === "open" ? "warn" : s === "answered" ? "good" : "mute"}` }, t(`sup.st.${s}`));

/** WhatsApp and e-mail, when the administrators gave them. */
function elsewhere(conf, no = "") {
  const wa = (conf.whatsapp ?? "").replace(/[^\d]/g, "");
  if (!wa && !conf.email) return null;
  return h("div", { class: "card stack" }, h("h2", {}, t("sup.elsewhere")), h("p", { class: "small muted" }, no ? t("sup.elsewhereNo", { no }) : t("sup.elsewhereText")),
    h("div", { class: "row" },
      wa ? h("a", { class: "btn", href: `https://wa.me/${wa}${no ? `?text=${encodeURIComponent(`${no}: `)}` : ""}`, target: "_blank", rel: "noopener" }, icon("phone", "sm"), "WhatsApp") : null,
      conf.email ? h("a", { class: "btn", href: `mailto:${conf.email}${no ? `?subject=${encodeURIComponent(no)}` : ""}` }, icon("mail", "sm"), conf.email) : null));
}

function newForm() {
  const signed = !!S.me;
  const name = h("input", { required: true, autocomplete: "name", placeholder: t("ph.personName") });
  const contact = h("input", { placeholder: t("sup.contactPh") });
  const email = h("input", { type: "email", autocomplete: "email", placeholder: "name@company.ge" });
  const text = h("textarea", { required: true, rows: 5, placeholder: t("sup.textPh") });
  const err = h("div", { class: "note bad hidden" });
  return h("form", { class: "card stack", onsubmit: async (e) => {
    e.preventDefault();
    try {
      const r = await api("POST", "support/threads", { name: name.value, contact: contact.value, email: email.value, text: text.value });
      if (r.token) localStorage.setItem(KEY, JSON.stringify([{ id: r.id, no: r.no, token: r.token }, ...guestList()].slice(0, 20)));
      toast(t("sup.sent"));
      go(`#/support/${r.id}`);
    } catch (x) { err.textContent = errText(x); err.classList.remove("hidden"); }
  } },
  h("h2", {}, t("sup.new")),
  signed ? null : h("div", { class: "form-grid" }, field(t("auth.name"), name, { req: true }), field(t("sup.contact"), contact, { hint: t("sup.contactHint") }), field(t("auth.emailOptional"), email, { hint: t("sup.emailWhy") })),
  field(t("sup.text"), text, { req: true }), err,
  h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary" }, icon("send", "sm"), t("sup.send"))));
}

async function threadView(id, conf, admin) {
  const token = guestToken(id);
  let d;
  try { d = await call("GET", `support/threads/${id}`, undefined, token); }
  catch (x) { return h("div", { class: "stack" }, h("div", { class: "note bad" }, errText(x)), h("a", { href: "#/support" }, t("auth.back"))); }
  const text = h("textarea", { rows: 3, required: true, placeholder: admin ? t("sup.answerPh") : t("sup.morePh") });
  const send = h("form", { class: "card stack", onsubmit: async (e) => {
    e.preventDefault();
    if (await act(() => call("POST", `support/threads/${id}/messages`, { text: text.value }, token), admin ? t("sup.answered") : t("sup.sent"))) go(`#/support/${id}`);
  } }, field(admin ? t("sup.answer") : t("sup.more"), text), h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary" }, icon("send", "sm"), t("sup.send"))));
  const msgs = h("div", { class: "thread" }, d.messages.map((m) => h("div", { class: `chat-msg ${m.side === "staff" ? "staff" : "user"}` },
    h("div", { class: "chat-head" }, h("b", {}, m.author), " ", h("span", { class: "tiny faint" }, fmtDate(m.at, true), m.via !== "site" ? ` · ${m.via}` : "")),
    h("div", { class: "chat-text" }, m.text))));
  const head = h("div", { class: "page-head" }, h("div", {},
    h("div", { class: "crumbs" }, h("a", { href: "#/support" }, t("nav.support")), h("span", { class: "sep" }, "›"), d.no),
    h("h1", {}, d.no, " ", statusBadge(d.status)),
    h("p", { class: "sub" }, d.name, d.contact ? ` · ${d.contact}` : "", d.email ? ` · ${d.email}` : "")),
    admin ? h("div", { class: "actions" }, h("button", { class: "btn", onclick: async () => { if (await act(() => call("POST", `support/threads/${id}/status`, { status: d.status === "closed" ? "open" : "closed" }))) go(`#/support/${id}`); } }, d.status === "closed" ? t("sup.reopen") : t("sup.close"))) : null);
  const side = admin ? accountBox(d) : null;
  const main = h("div", { class: "stack" }, h("div", { class: "card" }, msgs), d.status === "closed" && !admin ? h("div", { class: "note" }, t("sup.closedText")) : null, send, admin ? null : elsewhere(conf, d.no));
  return h("div", { class: "stack" }, head, side ? h("div", { class: "cols-2-1" }, main, side) : main);
}

/** For the administrators: who wrote, and a password reset link to hand over. */
function accountBox(d) {
  const a = d.account;
  return h("div", { class: "card stack" }, h("h2", {}, t("sup.account")),
    a ? h("div", { class: "stack tight" }, h("div", {}, h("b", {}, a.name), " ", h("span", { class: "mono faint" }, a.login)),
      a.email ? h("div", { class: "small" }, icon("mail", "sm"), " ", a.email) : null,
      a.tg_name ? h("div", { class: "small" }, icon("send", "sm"), " @", a.tg_name) : null,
      h("div", { class: "row" },
        h("button", { class: "btn sm", onclick: async () => { const r = await act(() => api("POST", `admin/accounts/${a.id}/reset`)); if (r) showLink(t("acc.resetLink"), t("acc.resetLinkText", { login: a.login }), r.resetUrl); } }, icon("link", "sm"), t("acc.resetLink")),
        h("a", { class: "btn sm", href: "#/settings/users" }, t("acc.open"))))
      : h("p", { class: "small muted" }, t("sup.guest")),
    h("p", { class: "tiny faint" }, t("sup.replyWays")));
}

async function inbox() {
  const { items } = await api("GET", "support/inbox");
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.support")), h("p", { class: "sub" }, t("sup.inboxSub"))),
      h("div", { class: "actions" }, h("a", { class: "btn", href: "#/admin/support" }, icon("settings", "sm"), t("sup.contacts")))),
    items.length ? h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("sup.conv")), h("th", {}, t("sup.last")), h("th", {}, t("ui.status")), h("th", {}, t("sup.updated")))),
      h("tbody", {}, items.map((x) => h("tr", { class: `link${x.unseen ? " sel" : ""}`, onclick: () => go(`#/support/${x.id}`) },
        h("td", {}, h("div", { class: "cell-main" }, h("span", { class: "thumb" }, icon(x.userId ? "user" : "chat")), h("span", {}, h("div", { class: "t1" }, x.no, " · ", x.name), h("div", { class: "t2" }, x.contact || x.email || "—")))),
        h("td", { class: "small" }, (x.last ?? "").slice(0, 120)),
        h("td", {}, statusBadge(x.status)),
        h("td", { class: "small muted" }, ago(x.updatedAt)))))))) : empty("chat", t("sup.none"), t("sup.noneText")));
}
