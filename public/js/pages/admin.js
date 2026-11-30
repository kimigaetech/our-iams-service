// Administration of the instance: sign-up and sign-in rules, Google / Microsoft, the Telegram bot, support
// contacts, mail, the sign-in log. Administrators only.
import { h, icon, fmtDate, select, field, toast, confirmDialog, errText } from "../ui.js";
import { t, L } from "../i18n.js";
import { api, mode, ORG } from "../api.js";
import { S, go, act } from "../state.js";

/** The platform sets every channel; an organization only its sign-in rules and the access of the platform's support. */
const TABS = ORG ? ["signin", "access", "authlog"] : ["signin", "telegram", "support", "mail", "authlog"];

export async function admin(route) {
  if (S.me.user.kind !== "admin" && !S.me.rights?.includes("settings")) return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.forbidden")));
  const tab = TABS.includes(route.params[0]) ? route.params[0] : "signin";
  const body = mode.local ? h("div", { class: "note info" }, t("adm.demo")) : await ({ signin, telegram, support, mail: mailTab, authlog, access })[tab]();
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.admin")), h("p", { class: "sub" }, t(ORG ? "org.adminSub" : "adm.sub")))),
    h("div", { class: "seg", style: "flex-wrap:wrap" }, TABS.map((k) => h("a", { class: k === tab ? "on" : "", href: `#/admin/${k}` }, t(`adm.tab.${k}`)))),
    body);
}
const saveRow = (fn) => h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", onclick: fn }, t("ui.save")));
const check = (el, label, hint) => h("label", { class: "check" }, el, h("span", {}, label, hint ? h("small", {}, hint) : null));

async function signin() {
  const p = await api("GET", "admin/config");
  const a = p.auth;
  const save = (path, b) => act(() => api("PUT", `admin/${path}`, b), t("ui.saved"));
  const signup = h("input", { type: "checkbox", checked: a.signup });
  const needEmail = h("input", { type: "checkbox", checked: a.require.email });
  const needTg = h("input", { type: "checkbox", checked: a.require.telegram, disabled: !p.telegram.on });
  const tpl = select("template", (S.boot?.settings?.templates ?? []).map((x) => [x.id, L(x.name)]), a.template);
  const auto = h("input", { type: "checkbox", checked: a.autoApprove });
  const emailMode = select("emailMode", ["off", "soft", "strict"].map((m) => [m, t(`adm.em.${m}`)]), a.emailMode);
  const minLength = h("input", { type: "number", min: 8, max: 64, value: a.policy.minLength });
  const minEntropy = h("input", { type: "number", min: 28, max: 128, value: a.policy.minEntropy });
  const classesUntil = h("input", { type: "number", min: 28, max: 160, value: a.policy.classesUntil });
  const authCard = h("div", { class: "card stack" }, h("h2", {}, t("adm.signupTitle")),
    check(signup, t("adm.signupOpen"), t("adm.signupOpenHint")),
    h("div", { class: "stack tight", style: "padding-left:26px" },
      check(needEmail, t("adm.needEmail"), t("adm.needEmailHint")),
      check(needTg, t("adm.needTelegram"), p.telegram.on ? t("adm.needTelegramHint") : t("adm.telegramFirst")),
      h("p", { class: "tiny faint" }, t("adm.needNone"))),
    h("div", { class: "form-grid" }, field(t("adm.signupTemplate"), tpl, { hint: t("adm.signupTemplateHint") })),
    check(auto, t("adm.autoApprove"), t("adm.autoApproveHint")),
    h("div", { class: "form-grid" }, field(t("adm.emailMode"), emailMode, { hint: t(`adm.em.${a.emailMode}.d`) })),
    h("h3", {}, t("adm.policy")),
    h("div", { class: "form-grid" }, field(t("adm.minLength"), minLength), field(t("adm.minEntropy"), minEntropy, { hint: t("adm.minEntropyHint") }), field(t("adm.classesUntil"), classesUntil, { hint: t("adm.classesUntilHint") })),
    saveRow(() => save("auth", { signup: signup.checked, require: { email: needEmail.checked, telegram: needTg.checked }, template: tpl.value, autoApprove: auto.checked, emailMode: emailMode.value, policy: { minLength: minLength.value, minEntropy: minEntropy.value, classesUntil: classesUntil.value } })));
  const prov = (k) => {
    const c = p.oauth[k];
    const on = h("input", { type: "checkbox", checked: c.on });
    const id = h("input", { value: c.clientId, spellcheck: "false", autocomplete: "off" });
    const secret = h("input", { type: "password", value: c.secret, autocomplete: "new-password", placeholder: t("adm.secretKeep") });
    const tenant = k === "microsoft" ? h("input", { value: c.tenant ?? "common", spellcheck: "false" }) : null;
    return { k, on, id, secret, tenant, el: h("div", { class: "stack tight" }, h("h3", {}, t(`auth.prov.${k}`)),
      check(on, t("adm.oauthOn")),
      h("div", { class: "form-grid" }, field("Client ID", id), field("Client secret", secret), tenant ? field(t("adm.tenant"), tenant, { hint: t("adm.tenantHint") }) : null,
        field(t("adm.redirect"), h("input", { value: p.oauthRedirect[k], readonly: true, onclick: (e) => e.target.select() }), { hint: t(`adm.redirect.${k}`), wide: true }))) };
  };
  const provs = ["google", "microsoft"].map(prov);
  const oauthCard = h("div", { class: "card stack" }, h("h2", {}, t("adm.oauthTitle")), h("p", { class: "small muted" }, t("adm.oauthHint")), provs.map((x) => x.el),
    saveRow(() => save("oauth", Object.fromEntries(provs.map((x) => [x.k, { on: x.on.checked, clientId: x.id.value, secret: x.secret.value, ...(x.tenant ? { tenant: x.tenant.value } : {}) }])))));
  if (ORG) {
    // An organization: who may sign in and how; accounts are made by its administrators, never by sign-up.
    const policyCard = h("div", { class: "card stack" }, h("h2", {}, t("adm.policy")), h("p", { class: "small muted" }, t("org.policyHint")),
      h("div", { class: "form-grid" }, field(t("adm.emailMode"), emailMode, { hint: t(`adm.em.${a.emailMode}.d`) })),
      h("div", { class: "form-grid" }, field(t("adm.minLength"), minLength), field(t("adm.minEntropy"), minEntropy, { hint: t("adm.minEntropyHint") }), field(t("adm.classesUntil"), classesUntil, { hint: t("adm.classesUntilHint") })),
      h("p", { class: "small muted" }, t("org.require2faHint"), " ", h("a", { href: "#/settings/company" }, t("nav.settings"))),
      saveRow(() => save("auth", { emailMode: emailMode.value, policy: { minLength: minLength.value, minEntropy: minEntropy.value, classesUntil: classesUntil.value } })));
    return h("div", { class: "stack" }, policyCard);
  }
  return h("div", { class: "stack" }, authCard, oauthCard);
}

/** Access of the platform's support to this organization: given for a number of days, taken back at once. */
async function access() {
  const r = await api("GET", "admin/support");
  const open = r.until > Date.now();
  const days = select("days", [1, 3, 7, 14, 30].map((d) => [d, t("org.days", { n: d })]), 3);
  return h("div", { class: "card stack" }, h("h2", {}, t("org.access")), h("p", { class: "small muted" }, t("org.accessHint")),
    open ? h("div", { class: "note warn" }, icon("shield", "sm"), t("org.accessOpen", { until: new Date(r.until).toLocaleString() })) : h("div", { class: "note" }, icon("shield", "sm"), t("org.accessClosed")),
    h("div", { class: "row" }, days,
      h("button", { class: "btn primary", onclick: async () => { if (await act(() => api("PUT", "admin/support", { days: Number(days.value) }), t("ui.saved"))) go("#/admin/access"); } }, open ? t("org.accessExtend") : t("org.accessGive")),
      open ? h("button", { class: "btn danger ghost", onclick: async () => { if (await act(() => api("PUT", "admin/support", { days: 0 }), t("ui.saved"))) go("#/admin/access"); } }, t("org.accessTake")) : null));
}

async function telegram() {
  const p = await api("GET", "admin/config");
  const tg = p.telegram;
  const token = h("input", { type: "password", value: tg.token, placeholder: "123456789:AA…", autocomplete: "new-password", spellcheck: "false" });
  const on = h("input", { type: "checkbox", checked: tg.on });
  const modeSel = select("mode", [["polling", t("tg.polling")], ["webhook", t("tg.webhook")]], tg.mode);
  const err = h("div", { class: "note bad hidden" });
  const bindBox = h("div", { class: "stack tight" });
  return h("div", { class: "stack" },
    h("div", { class: "card stack" }, h("h2", {}, t("tg.bot")), h("p", { class: "small muted" }, t("tg.botHint")),
      tg.username ? h("div", { class: "note good" }, icon("send", "sm"), h("span", {}, "@", tg.username)) : null,
      h("div", { class: "form-grid" }, field(t("tg.token"), token, { hint: t("tg.tokenHint") }), field(t("tg.mode"), modeSel, { hint: t("tg.modeHint", { url: tg.webhook }) })),
      check(on, t("tg.on"), t("tg.onHint")), err,
      h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", onclick: async () => {
        err.classList.add("hidden");
        try { await api("PUT", "admin/telegram", { token: token.value, on: on.checked, mode: modeSel.value }); toast(t("ui.saved")); go("#/admin/telegram"); }
        catch (e) { err.textContent = `${errText(e)} ${e.params?.text ?? ""}`; err.classList.remove("hidden"); }
      } }, t("ui.save")))),
    h("div", { class: "card stack" }, h("h2", {}, t("tg.supportChat")), h("p", { class: "small muted" }, t("tg.supportChatHint")),
      tg.supportChat ? h("div", { class: "row" }, h("span", { class: "badge good" }, h("span", { class: "dot" }), tg.supportChat),
        h("button", { class: "btn sm", onclick: () => act(() => api("POST", "admin/telegram/test"), t("tg.testSent")) }, t("tg.test")),
        h("button", { class: "btn sm ghost", onclick: async () => { if (await confirmDialog(t("tg.unbindQ"))) { await act(() => api("PUT", "admin/telegram", { clearChat: true })); go("#/admin/telegram"); } } }, t("tg.unbind"))) : null,
      h("div", {}, h("button", { class: "btn", disabled: !tg.on, onclick: async () => {
        const r = await act(() => api("POST", "admin/telegram/bind"));
        if (r) bindBox.replaceChildren(h("div", { class: "note info" }, h("span", {}, t("tg.bindSteps", { bot: `@${r.username}` }), " ", h("code", { class: "mono strong" }, `/bind ${r.code}`))));
      } }, icon("link", "sm"), tg.supportChat ? t("tg.rebind") : t("tg.bind"))),
      bindBox));
}

async function support() {
  const p = await api("GET", "admin/config");
  const wa = h("input", { value: p.support.whatsapp, placeholder: "+995 5xx xx xx xx", inputmode: "tel" });
  const email = h("input", { type: "email", value: p.support.email, placeholder: "support@company.ge" });
  return h("div", { class: "stack" },
    h("div", { class: "card stack" }, h("h2", {}, t("sup.contacts")), h("p", { class: "small muted" }, t("sup.contactsHint")),
      h("div", { class: "form-grid" }, field("WhatsApp", wa, { hint: t("sup.waHint") }), field(t("sup.email"), email, { hint: t("sup.emailHint") })),
      saveRow(() => act(() => api("PUT", "admin/support", { whatsapp: wa.value, email: email.value }), t("ui.saved")))),
    h("div", { class: "note" }, icon("chat", "sm"), h("span", {}, t("sup.inboxHint"), " ", h("a", { href: "#/support" }, t("nav.support")))));
}

async function mailTab() {
  if (mode.local) return h("div", { class: "note info" }, t("adm.demo"));
  const p = await api("GET", "admin/config");
  const m = p.mail;
  const modeSel = select("mode", ["log", "relay", "direct"].map((x) => [x, t(`adm.mm.${x}`)]), m.mode);
  const inp = (v, attrs = {}) => h("input", { value: v ?? "", spellcheck: "false", autocomplete: "off", ...attrs });
  const fromLocal = inp(m.fromLocal), fromName = inp(m.fromName), domain = inp(m.domain, { placeholder: new URL(p.appUrl).hostname });
  const selector = inp(m.selector), helo = inp(m.helo, { placeholder: p.mailEffective.helo }), ip = inp(m.ip, { placeholder: "203.0.113.10" });
  const rHost = inp(m.relay.host, { placeholder: "smtp.example.com" }), rPort = inp(m.relay.port, { type: "number" }), rUser = inp(m.relay.user), rPass = h("input", { type: "password", value: m.relay.pass, placeholder: t("adm.secretKeep"), autocomplete: "new-password" });
  const rSecure = h("input", { type: "checkbox", checked: m.relay.secure });
  const relayBox = h("div", { class: "form-grid" }, field(t("adm.relayHost"), rHost), field(t("adm.relayPort"), rPort, { hint: t("adm.relayPortHint") }), field(t("adm.relayUser"), rUser), field(t("adm.relayPass"), rPass),
    h("label", { class: "check wide" }, rSecure, h("span", {}, t("adm.relaySecure"))));
  const directBox = h("div", { class: "form-grid" }, field(t("adm.mailIp"), ip, { hint: t("adm.mailIpHint") }), field(t("adm.mailHelo"), helo, { hint: t("adm.mailHeloHint") }), field(t("adm.dkimSelector"), selector));
  const showModeBoxes = () => { relayBox.style.display = modeSel.value === "relay" ? "" : "none"; directBox.style.display = modeSel.value === "direct" ? "" : "none"; };
  modeSel.addEventListener("change", showModeBoxes);
  showModeBoxes();
  const err = h("div", { class: "note bad hidden" });
  const dnsBox = h("div", { class: "stack tight" });
  const to = h("input", { type: "email", placeholder: S.me.user.email ?? "you@example.com", value: S.me.user.email ?? "" });
  const conf = h("div", { class: "card stack" }, h("h2", {}, t("adm.mailTitle")),
    h("div", { class: "form-grid" }, field(t("adm.mailMode"), modeSel, { hint: t("adm.mailModeHint") }), field(t("adm.fromLocal"), fromLocal, { hint: t("adm.fromHint", { from: p.mailEffective.from }) }), field(t("adm.fromName"), fromName), field(t("adm.mailDomain"), domain)),
    relayBox, directBox, err,
    h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", onclick: async () => {
      err.classList.add("hidden");
      try {
        await api("PUT", "admin/mail", { mode: modeSel.value, fromLocal: fromLocal.value, fromName: fromName.value, domain: domain.value, selector: selector.value, helo: helo.value, ip: ip.value, relay: { host: rHost.value, port: rPort.value, user: rUser.value, pass: rPass.value, secure: rSecure.checked } });
        toast(t("ui.saved")); go("#/admin/mail");
      } catch (e) { err.textContent = `${errText(e)} ${e.params?.field ?? ""}`; err.classList.remove("hidden"); }
    } }, t("ui.save"))));
  const dkim = h("div", { class: "card stack" }, h("h2", {}, t("adm.dkimTitle")), h("p", { class: "small muted" }, t("adm.dkimHint")),
    m.dkimPub ? h("textarea", { rows: 3, readonly: true, onclick: (e) => e.target.select() }, `v=DKIM1; k=rsa; p=${m.dkimPub}`) : h("p", { class: "small" }, t("adm.dkimNone")),
    h("div", { class: "row" },
      h("button", { class: "btn", onclick: async () => { if (m.dkimPub && !(await confirmDialog(t("adm.dkimNewQ")))) return; if (await act(() => api("POST", "admin/mail/key"), t("ui.saved"))) go("#/admin/mail"); } }, icon("key", "sm"), m.dkimPub ? t("adm.dkimNew") : t("adm.dkimMake")),
      h("button", { class: "btn", onclick: async () => {
        dnsBox.replaceChildren(h("p", { class: "small muted" }, t("ui.loading")));
        const r = await act(() => api("GET", "admin/mail/dns"));
        if (r) dnsBox.replaceChildren(h("table", { class: "t small" }, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, t("adm.dnsName")), h("th", {}, t("adm.dnsType")), h("th", {}, t("adm.dnsExpected")), h("th", {}, t("adm.dnsFound")))),
          h("tbody", {}, r.rows.map((x) => h("tr", {}, h("td", {}, h("span", { class: `badge ${x.ok ? "good" : x.optional ? "warn" : "bad"}` }, x.key.toUpperCase())), h("td", { class: "mono" }, x.name), h("td", {}, x.type), h("td", { class: "mono small" }, x.expected.length > 60 ? `${x.expected.slice(0, 60)}…` : x.expected), h("td", { class: "mono small" }, x.found.join(" | ").slice(0, 80) || "—"))))));
      } }, icon("search", "sm"), t("adm.dnsCheck"))),
    dnsBox);
  const test = h("div", { class: "card stack" }, h("h2", {}, t("adm.mailTest")),
    h("div", { class: "row nowrap" }, to, h("button", { class: "btn", onclick: () => act(() => api("POST", "admin/mail/test", { to: to.value }), t("adm.mailQueued")) }, t("adm.mailSend"))));
  const { items } = await api("GET", "admin/mail/log");
  const st = { sent: "good", queued: "info", failed: "bad", logged: "mute" };
  const log = h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t small" },
    h("thead", {}, h("tr", {}, h("th", {}, t("adm.mailWhen")), h("th", {}, t("adm.mailTo")), h("th", {}, t("adm.mailSubject")), h("th", {}, t("ui.status")))),
    h("tbody", {}, items.map((x) => h("tr", {}, h("td", { class: "nowrap" }, fmtDate(x.created_at, true)), h("td", {}, x.to_addr), h("td", {}, x.subject ?? x.kind,
      x.text ? h("details", {}, h("summary", { class: "tiny" }, t("adm.mailBody")), h("pre", { class: "tiny", style: "white-space:pre-wrap" }, x.text)) : null),
    h("td", {}, h("span", { class: `badge ${st[x.status] ?? ""}` }, t(`adm.ms.${x.status}`)), x.last_text ? h("div", { class: "tiny faint" }, `${x.last_code ?? ""} ${x.last_text}`.slice(0, 120)) : null)))))));
  return h("div", { class: "stack" }, conf, dkim, test, h("h2", {}, t("adm.mailLog")), log);
}

async function authlog() {
  if (mode.local) return h("div", { class: "note info" }, t("adm.demo"));
  const { items } = await api("GET", "admin/authlog");
  return h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t small" },
    h("thead", {}, h("tr", {}, h("th", {}, t("adm.mailWhen")), h("th", {}, t("adm.user")), h("th", {}, t("adm.event")), h("th", {}, "IP"), h("th", {}, t("adm.device")))),
    h("tbody", {}, items.map((x) => h("tr", { class: x.event.endsWith(":fail") ? "bad-row" : "" }, h("td", { class: "nowrap" }, fmtDate(x.at, true)), h("td", {}, x.name ?? "", h("div", { class: "tiny faint" }, x.login ?? "")),
      h("td", {}, t(`auth.ev.${x.event.split(":")[0]}`), " ", x.event.split(":")[1] ?? ""), h("td", { class: "mono" }, x.ip), h("td", { class: "tiny faint" }, (x.ua ?? "").slice(0, 60))))))));
}
