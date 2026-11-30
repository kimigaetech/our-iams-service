// Accounts in the interface: sign-in (login or e-mail, Google, Microsoft), codes of the second factor, the first
// start, sign-up, a forgotten password, invitations; what a session still has to do; the profile; notices.
import { h, icon, field, select, errText, toast, formDialog, fmtDate, ago, empty, dialog } from "../ui.js";
import { t, lang } from "../i18n.js";
import { api, books, mode, ORG } from "../api.js";
import { S, go, act } from "../state.js";
import { checkPassword } from "/shared/password.js";
import { noticeText, NOTICE_KINDS } from "/shared/notices.js";
import { qrSvg } from "/shared/qr.js";

const policy = () => S.cfg?.auth?.policy;
const showErr = (el, x) => { el.textContent = errText(x); el.classList.remove("hidden"); };
const reload = (hash = "#/") => { location.hash = hash; location.reload(); };
const loginInput = (attrs = {}) => h("input", { autocomplete: "username", spellcheck: "false", autocapitalize: "none", ...attrs });

// ---------- password with a meter ----------
/** A new-password input: the bar fills with the entropy, the list says what is missing. */
export function passwordInput({ who = () => ({}), autocomplete = "new-password" } = {}) {
  const input = h("input", { type: "password", autocomplete, required: true, spellcheck: "false" });
  const bar = h("i");
  const tips = h("div", { class: "pw-tips tiny" });
  const show = h("button", { type: "button", class: "icon-btn sm", title: t("pw.show"), onclick: () => { input.type = input.type === "password" ? "text" : "password"; } }, icon("eye", "sm"));
  const draw = () => {
    const r = checkPassword(input.value, policy(), who());
    const need = r.policy.minEntropy;
    bar.style.width = `${Math.min(100, Math.round((r.bits / Math.max(need * 1.4, 1)) * 100))}%`;
    bar.className = r.ok ? "ok" : r.bits >= need * 0.7 ? "mid" : "low";
    tips.replaceChildren(input.value ? h("span", { class: r.ok ? "good" : "" }, t(r.ok ? "pw.ok" : "pw.bits", { bits: r.bits, need })) : h("span", { class: "faint" }, t("pw.rule", { n: r.policy.minLength })),
      input.value ? r.problems.filter((p) => p !== "pw.weak").map((p) => h("span", { class: "bad" }, t(p, { n: r.policy.minLength }))) : null);
    return r;
  };
  input.addEventListener("input", draw);
  draw();
  return { el: h("div", { class: "pw" }, h("div", { class: "pw-row" }, input, show), h("div", { class: "pw-bar" }, bar), tips), input, check: draw };
}

/** Problems of a refused password as one line. */
export const pwError = (e) => (e?.code === "err.passwordPolicy" ? `${t("err.passwordPolicy")} ${(e.params?.problems ?? []).filter((p) => p !== "pw.weak").map((p) => t(p, { n: policy()?.minLength ?? 12 })).join(" · ")}` : errText(e));
const pwFail = (el, x) => { el.textContent = pwError(x); el.classList.remove("hidden"); };

// ---------- signed-out cards ----------
function oauthButtons() {
  const list = S.cfg?.auth?.oauth ?? [];
  if (!list.length) return null;
  return h("div", { class: "stack tight" },
    h("div", { class: "or" }, h("span", {}, t("auth.or"))),
    list.map((p) => h("a", { class: "btn block", href: `/api/auth/oauth/${p}/start` }, icon(p === "google" ? "globe" : "grid", "sm"), t(`auth.with.${p}`))));
}
const supportLink = () => h("a", { href: ORG ? "/#/support" : "#/support", target: ORG ? "_blank" : null }, icon("help", "sm"), " ", t("sup.write"));

export function signinCard(query) {
  const login = loginInput({ required: true, placeholder: t("ph.login") });
  const pass = h("input", { type: "password", autocomplete: "current-password", required: true });
  const err = h("div", { class: "note bad hidden" });
  const q = query ?? new URLSearchParams();
  const msg = q.get("verify") === "expired" ? t("auth.linkExpired") : q.get("oauth") ? t(`auth.oauth.${q.get("oauth")}`) : q.get("reset") ? t("auth.resetDone") : q.get("bridge") ? t(`org.bridge.${q.get("bridge")}`) : null;
  const card = h("form", { class: "card auth-card stack", onsubmit: async (e) => {
    e.preventDefault();
    try {
      const r = await api("POST", "auth/signin", { login: login.value, password: pass.value });
      if (r.twofa) return card.replaceWith(codeCard(r));
      reload();
    } catch (x) { showErr(err, x); }
  } },
  h("h2", {}, t("auth.signin")),
  ORG && S.cfg?.org ? h("p", { class: "small muted" }, t("org.signinHint", { name: S.cfg.org.name, n: S.cfg.org.n })) : null,
  msg ? h("div", { class: "note info" }, msg) : null,
  field(t("auth.login"), login), field(t("auth.password"), pass), err,
  h("button", { class: "btn primary block lg" }, t("auth.signin")),
  oauthButtons(),
  h("div", { class: "row small", style: "justify-content:space-between" },
    h("a", { href: "#/forgot" }, t("auth.forgot")),
    S.cfg?.auth?.signup ? h("span", { class: "muted" }, t("auth.noAccount"), " ", h("a", { href: "#/signup" }, t("auth.signup"))) : null),
  ORG ? h("p", { class: "small muted" }, t("org.ownerHint"), " ", h("a", { href: "/#/signin" }, t("org.platformSignin"))) : null,
  h("p", { class: "small" }, supportLink()));
  return card;
}

/** The second step: a code by e-mail or Telegram, a code of the authenticator app, or a recovery code. */
export function codeCard({ challenge, method }, { onDone } = {}) {
  let recovery = false;
  const code = h("input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, required: true, placeholder: "000000", class: "code-in" });
  const err = h("div", { class: "note bad hidden" });
  const text = h("p", { class: "small muted" }, t(`auth.code.${method}`));
  const swap = h("button", { type: "button", class: "linkish small", onclick: () => {
    recovery = !recovery;
    code.value = "";
    code.maxLength = recovery ? 12 : 6;
    code.inputMode = recovery ? "text" : "numeric";
    code.placeholder = recovery ? "xxxx-xxxx" : "000000";
    text.textContent = recovery ? t("auth.code.recovery") : t(`auth.code.${method}`);
    swap.textContent = recovery ? t("auth.useCode") : t("auth.useRecovery");
    code.focus();
  } }, t("auth.useRecovery"));
  return h("form", { class: "card auth-card stack", onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api("POST", "auth/2fa", { challenge, code: code.value, recovery });
      if (onDone) return onDone();
      reload();
    } catch (x) { showErr(err, x); }
  } },
  h("h2", {}, t("auth.codeTitle")), text,
  field(t("auth.code"), code), err,
  h("button", { class: "btn primary block lg" }, t("auth.codeOk")),
  h("div", { class: "row small", style: "justify-content:space-between" }, swap, supportLink()));
}

/** Sign-up: a login and a password; e-mail when the instance requires it (or the person wants letters). */
export function signupCard(cfg, { fields = [], collect = () => ({}), check = () => null } = {}) {
  const a = cfg.auth ?? {};
  const name = h("input", { autocomplete: "name", required: true, placeholder: t("ph.personName") });
  const login = loginInput({ required: true, pattern: "[a-z0-9][a-z0-9._\\-]{1,39}", placeholder: t("ph.newLogin") });
  const email = h("input", { type: "email", autocomplete: "email", required: !!a.require?.email, placeholder: "name@company.ge" });
  const pw = passwordInput({ who: () => ({ email: email.value, name: name.value, login: login.value }) });
  const err = h("div", { class: "note bad hidden" });
  const card = h("form", { class: "card auth-card stack", onsubmit: async (e) => {
    e.preventDefault();
    if (!pw.check().ok) return pwFail(err, { code: "err.passwordPolicy", params: { problems: pw.check().problems } });
    const bad = check();
    if (bad) return pwFail(err, { code: bad });
    try {
      const r = await api("POST", "auth/signup", { name: name.value, login: login.value.trim().toLowerCase(), email: email.value, password: pw.input.value, lang: lang.ui, ...collect() });
      if (r.verify) return card.replaceWith(h("div", { class: "card auth-card stack" }, h("h2", {}, t("auth.checkMail")), h("p", {}, t("auth.checkMailText", { email: email.value }))));
      reload();
    } catch (x) { pwFail(err, x); }
  } },
  h("h2", {}, t("auth.signup")),
  a.approval ? h("p", { class: "small muted" }, t("auth.approvalHint")) : null,
  field(t("auth.name"), name, { req: true }),
  field(t("auth.newLogin"), login, { req: true, hint: t("auth.loginRule") }),
  field(a.require?.email ? t("auth.email") : t("auth.emailOptional"), email, { req: !!a.require?.email, hint: a.require?.email ? null : t("auth.emailWhy") }),
  field(t("auth.password"), pw.el, { req: true }),
  a.require?.telegram && a.telegram?.on ? h("div", { class: "note info" }, icon("send", "sm"), t("auth.telegramNext")) : null,
  fields,
  err,
  h("button", { class: "btn primary block lg" }, t("auth.create")),
  oauthButtons(),
  h("p", { class: "small muted" }, t("auth.haveAccount"), " ", h("a", { href: "#/signin" }, t("auth.signin"))));
  return card;
}

/** The first start of an empty instance: the company and its first administrator. */
export function firstRunCard(cfg) {
  const company = h("input", { required: true, placeholder: t("ph.company") });
  const currency = select("currency", [["GEL", "₾ GEL"], ["USD", "USD"], ["EUR", "EUR"]], "GEL");
  const sample = h("input", { type: "checkbox" });
  const name = h("input", { autocomplete: "name", required: true, placeholder: t("ph.personName") });
  const login = loginInput({ required: true, value: "admin", pattern: "[a-z0-9][a-z0-9._\\-]{1,39}" });
  const email = h("input", { type: "email", autocomplete: "email", placeholder: "name@company.ge" });
  const pw = passwordInput({ who: () => ({ email: email.value, name: name.value, login: login.value }) });
  const err = h("div", { class: "note bad hidden" });
  return h("form", { class: "card auth-card stack", onsubmit: async (e) => {
    e.preventDefault();
    if (!pw.check().ok) return pwFail(err, { code: "err.passwordPolicy", params: { problems: pw.check().problems } });
    try {
      await api("POST", "auth/signup", { name: name.value, login: login.value.trim().toLowerCase(), email: email.value, password: pw.input.value, lang: lang.ui,
        instance: { name: company.value, currency: currency.value, sample: sample.checked } });
      reload("#/start");
    } catch (x) { pwFail(err, x); }
  } },
  h("h2", {}, t("first.title")), h("p", { class: "small muted" }, t("first.text")),
  h("div", { class: "form-grid" }, field(t("first.company"), company, { req: true }), field(t("set.currency"), currency)),
  h("label", { class: "check" }, sample, h("span", {}, t("auth.sample"), h("small", {}, t("auth.sampleHint")))),
  h("hr"), h("b", {}, t("first.admin")),
  field(t("auth.name"), name, { req: true }),
  h("div", { class: "form-grid" }, field(t("auth.newLogin"), login, { req: true, hint: t("auth.loginRule") }), field(t("auth.emailOptional"), email, { hint: t("first.emailHint") })),
  field(t("auth.password"), pw.el, { req: true }), err,
  h("button", { class: "btn primary block lg" }, t("first.go")));
}

/** A forgotten password: the person chooses where the link goes; support is there for everything else. */
export function forgotCard() {
  const tg = !!S.cfg?.auth?.telegram?.on;
  let via = "email";
  const key = h("input", { type: "email", autocomplete: "email", required: true, placeholder: "name@company.ge" });
  const err = h("div", { class: "note bad hidden" });
  const hint = h("p", { class: "small muted" }, t("auth.forgot.email"));
  const seg = h("div", { class: "seg" }, ["email", "telegram"].map((v) => h("button", { type: "button", class: v === via ? "on" : "", onclick: (e) => {
    via = v;
    seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget));
    key.type = v === "email" ? "email" : "text";
    key.placeholder = v === "email" ? "name@company.ge" : t("ph.loginOrTg");
    key.autocomplete = v === "email" ? "email" : "username";
    hint.textContent = t(`auth.forgot.${v}`);
    key.value = "";
    key.focus();
  } }, v === "email" ? t("auth.byEmail") : t("auth.byTelegram"))));
  const card = h("form", { class: "card auth-card stack", onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api("POST", "auth/forgot", { channel: via, [via === "email" ? "email" : "login"]: key.value });
      card.replaceWith(h("div", { class: "card auth-card stack" }, h("h2", {}, t(via === "email" ? "auth.checkMail" : "auth.checkTelegram")),
        h("p", {}, t(`auth.forgotSent.${via}`)), h("p", { class: "small" }, t("auth.forgotNothing"), " ", supportLink()), h("a", { href: "#/signin" }, t("auth.back"))));
    } catch (x) { showErr(err, x); }
  } },
  h("h2", {}, t("auth.forgotTitle")),
  tg ? seg : null, hint,
  field(via === "email" ? t("auth.email") : t("auth.login"), key), err,
  h("button", { class: "btn primary block lg" }, t("auth.forgotSend")),
  h("div", { class: "note" }, icon("help", "sm"), h("span", {}, t("auth.forgotSupport"), " ", supportLink())),
  h("p", { class: "small" }, h("a", { href: "#/signin" }, t("auth.back"))));
  return card;
}

export function resetCard(query) {
  const token = query.get("t");
  const pw = passwordInput();
  const err = h("div", { class: "note bad hidden" });
  return h("form", { class: "card auth-card stack", onsubmit: async (e) => {
    e.preventDefault();
    try { await api("POST", "auth/reset", { token, password: pw.input.value }); location.hash = "#/signin?reset=1"; }
    catch (x) { pwFail(err, x); }
  } }, h("h2", {}, t("auth.resetTitle")), field(t("auth.newPassword"), pw.el), err, h("button", { class: "btn primary block lg" }, t("auth.resetOk")));
}

export async function inviteCard(query) {
  const token = query.get("t");
  let info;
  try { info = await api("GET", `auth/invite?t=${encodeURIComponent(token ?? "")}`); }
  catch (x) { return h("div", { class: "card auth-card stack" }, h("h2", {}, t("auth.inviteTitle")), h("div", { class: "note bad" }, errText(x)), h("a", { href: "#/signin" }, t("auth.signin"))); }
  const name = h("input", { value: info.name ?? "", required: true, autocomplete: "name" });
  const pw = passwordInput({ who: () => ({ email: info.email ?? "", name: name.value, login: info.login }) });
  const err = h("div", { class: "note bad hidden" });
  return h("form", { class: "card auth-card stack", onsubmit: async (e) => {
    e.preventDefault();
    try { await api("POST", "auth/invite", { token, name: name.value, password: pw.input.value }); reload(); }
    catch (x) { pwFail(err, x); }
  } },
  h("h2", {}, t("auth.inviteTitle")),
  h("p", {}, t("auth.inviteText", { by: info.by ?? "", name: S.cfg?.name ?? "" })),
  h("div", { class: "note" }, icon("user", "sm"), h("span", {}, t("auth.yourLogin"), " ", h("b", { class: "mono" }, info.login))),
  field(t("auth.name"), name), field(t("auth.password"), pw.el),
  err, h("button", { class: "btn primary block lg" }, t("auth.inviteOk")));
}

// ---------- what a signed-in session still has to do ----------
const signOut = async () => { await api("POST", "auth/signout").catch(() => {}); reload(); };
const gateShell = (...kids) => h("div", { class: "page narrow" }, h("div", { class: "card auth-card stack", style: "margin:24px auto 0;width:min(520px,100%)" }, ...kids,
  h("div", { class: "row small", style: "justify-content:space-between" }, supportLink(), h("button", { type: "button", class: "linkish", onclick: signOut }, t("auth.signout")))));

/** The account waits for an administrator. */
export function pendingPage() {
  return gateShell(h("h2", {}, t("gate.pendingTitle")), h("p", {}, t("gate.pendingText", { name: S.me.name })),
    h("p", { class: "small muted" }, t("gate.pendingHint")),
    h("button", { class: "btn", onclick: () => location.reload() }, icon("rotate", "sm"), t("gate.check")));
}

/** Sign-up requires a confirmed e-mail or a linked Telegram before work. */
export function channelsPage() {
  const g = S.me.gates;
  const box = h("div", { class: "stack" });
  if (g.includes("email")) box.append(emailBox());
  if (g.includes("telegram")) box.append(h("div", { class: "stack tight" }, h("b", {}, t("gate.telegram")), h("p", { class: "small muted" }, t("gate.telegramText")), telegramButton()));
  return gateShell(h("h2", {}, t("gate.channelsTitle")), box, h("button", { class: "btn", onclick: () => location.reload() }, icon("rotate", "sm"), t("gate.check")));
}
function emailBox() {
  const u = S.me.user;
  const email = h("input", { type: "email", value: u.email ?? "", required: true, placeholder: "name@company.ge" });
  return h("div", { class: "stack tight" }, h("b", {}, t("gate.email")),
    h("p", { class: "small muted" }, u.email ? t("auth.verifyBar", { email: u.email }) : t("gate.emailText")),
    h("div", { class: "row nowrap" }, email, h("button", { class: "btn", onclick: async () => {
      if (email.value.trim().toLowerCase() !== (u.email ?? "")) await act(() => api("POST", "auth/profile", { email: email.value }), t("auth.verifySent"));
      else await act(() => api("POST", "auth/verify/resend"), t("auth.verifySent"));
    } }, t("auth.verifyResend"))));
}
const telegramButton = (label = t("tg.link")) => h("button", { class: "btn primary", onclick: async () => {
  const r = await act(() => api("POST", "auth/telegram"));
  if (r?.url) window.open(r.url, "_blank", "noopener");
} }, icon("send", "sm"), label);

/** The instance requires a second factor: pass it, or set one up. */
export function need2faPage() {
  const u = S.me.user;
  if (!u.twofa) return gateShell(h("h2", {}, t("sec.gateTitle")), h("p", {}, t("sec.gateSetup")), twofaMethods(() => location.reload()));
  const box = gateShell(h("h2", {}, t("sec.gateTitle")), h("p", {}, t("sec.gateText")),
    h("button", { class: "btn primary", onclick: async () => {
      const r = await act(() => api("POST", "auth/stepup"));
      if (r) box.querySelector(".auth-card").replaceWith(codeCard(r, { onDone: () => location.reload() }));
    } }, t("sec.gateSend")));
  return box;
}

export function verifyBar() {
  const u = S.me?.user;
  if (!u?.email || u.verified || S.me.emailMode === "off" || mode.local || S.me.gates?.includes("email")) return null;
  return h("div", { class: "ro-bar" }, icon("alert", "sm"), t("auth.verifyBar", { email: u.email }), " ",
    h("button", { type: "button", class: "linkish", onclick: () => act(() => api("POST", "auth/verify/resend"), t("auth.verifySent")) }, t("auth.verifyResend")));
}

// ---------- notices ----------
export async function noticeBell() {
  let data = { items: [], unread: 0 };
  try { data = await books("GET", "notices?limit=12"); } catch { /* the bell is optional */ }
  const list = h("div", { class: "notice-list" });
  const draw = () => list.replaceChildren(data.items.length ? data.items.map(noticeRow) : h("p", { class: "small muted", style: "padding:10px" }, t("ntc.none")),
    h("div", { class: "row", style: "justify-content:space-between;padding:8px 10px" },
      h("a", { href: "#/notices", class: "small" }, t("ntc.all")),
      data.unread ? h("button", { type: "button", class: "btn sm ghost", onclick: async () => { await books("POST", "notices/read", { all: true }); data.items.forEach((n) => (n.read = true)); data.unread = 0; dot.remove(); draw(); } }, t("ntc.readAll")) : null));
  draw();
  const dot = data.unread ? h("span", { class: "bell-dot" }, data.unread > 9 ? "9+" : data.unread) : null;
  return h("details", { class: "pop-wrap" }, h("summary", { class: "icon-btn bell", title: t("ntc.title") }, icon("bell"), dot), h("div", { class: "pop menu wide-pop" }, list));
}
function noticeRow(n) {
  const [title, text] = noticeText(n, lang.data === "auto" ? lang.ui : lang.data);
  return h("a", { class: `notice ${n.sev}${n.read ? " read" : ""}`, href: n.link ?? "#/notices", onclick: () => { if (!n.read) void books("POST", "notices/read", { ids: [n.id] }); } },
    h("span", { class: "dot" }), h("span", { class: "grow" }, h("b", {}, title), h("span", { class: "small muted" }, text)), h("span", { class: "tiny faint" }, ago(n.at)));
}
export async function notices() {
  const data = await books("GET", "notices?limit=200");
  return h("div", { class: "page narrow" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("ntc.title")), h("p", { class: "sub" }, t("ntc.sub"))),
      data.unread ? h("div", { class: "actions" }, h("button", { class: "btn", onclick: async () => { await books("POST", "notices/read", { all: true }); go("#/notices"); } }, icon("check", "sm"), t("ntc.readAll"))) : null),
    data.items.length ? h("div", { class: "card flush notice-page" }, data.items.map(noticeRow)) : empty("bell", t("ntc.none"), t("ntc.noneText")),
    h("p", { class: "small muted" }, t("ntc.mailHint"), " ", h("a", { href: "#/profile" }, t("nav.profile"))));
}

// ---------- profile ----------
export async function profile(route) {
  const u = S.me.user;
  const cards = [mainCard(u)];
  if (!mode.local && !u.root) {
    cards.push(passwordCard(u), twofaCard(u), S.cfg?.auth?.telegram?.on ? telegramCard(u) : null);
    cards.push(ORG ? null : await linksCard(route), await sessionsCard());
  }
  if (ORG) cards.push(noticePrefsCard(u));
  return h("div", { class: "page narrow" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.profile")), h("p", { class: "sub" }, h("span", { class: "mono" }, u.login ?? ""), " · ", t(`kind.${u.kind}`)))),
    ...cards);
}

function mainCard(u) {
  const name = h("input", { value: u.name, required: true });
  const email = h("input", { type: "email", value: u.email ?? "", placeholder: "name@company.ge" });
  const uiLang = select("lang", [["ka", "ქართული"], ["en", "English"], ["ru", "Русский"]], u.lang ?? lang.ui);
  const err = h("div", { class: "note bad hidden" });
  return h("div", { class: "card stack" }, h("h2", {}, t("prof.main")),
    h("div", { class: "form-grid" },
      field(t("emp.name"), name),
      field(t("auth.email"), email, { hint: u.email ? (u.verified ? t("prof.emailOk") : t("prof.emailWait")) : t("auth.emailWhy") }),
      field(t("prof.mailLang"), uiLang, { hint: t("prof.mailLangHint") })), err,
    h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", disabled: mode.local || u.root, onclick: async () => {
      try { await api("POST", "auth/profile", { name: name.value, lang: uiLang.value, email: email.value }); toast(t("ui.saved")); S.me = await api("GET", "auth/me"); go("#/profile"); }
      catch (e) { showErr(err, e); }
    } }, t("ui.save"))));
}

function passwordCard(u) {
  const cur = h("input", { type: "password", autocomplete: "current-password" });
  const pw = passwordInput({ who: () => ({ email: u.email ?? "", name: u.name, login: u.login ?? "" }) });
  pw.input.required = false;
  const err = h("div", { class: "note bad hidden" });
  return h("div", { class: "card stack" }, h("h2", {}, t("prof.pwTitle")),
    h("div", { class: "form-grid" }, u.hasPassword ? field(t("prof.currentPassword"), cur) : h("p", { class: "small muted" }, t("prof.noPassword")), field(t("prof.newPassword"), pw.el)), err,
    h("p", { class: "tiny faint" }, t("prof.passwordOthers")),
    h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn", onclick: async () => {
      try { await api("POST", "auth/profile", { password: cur.value, newPassword: pw.input.value }); toast(t("prof.passwordChanged")); cur.value = ""; pw.input.value = ""; pw.check(); }
      catch (e) { pwFail(err, e); }
    } }, t("prof.changePassword"))));
}

/** The three ways of the second factor; `done` runs after one is set up. */
function twofaMethods(done) {
  const u = S.me.user;
  const tgOn = !!S.cfg?.auth?.telegram?.on;
  const row = (m, ic, ready, why) => h("div", { class: "list-item" },
    h("span", { class: "ic" }, icon(ic)),
    h("span", { class: "grow" }, h("div", { class: "t1" }, t(`2fa.${m}`)), h("div", { class: "t2" }, ready ? t(`2fa.${m}.d`) : why)),
    u.twofa === m ? h("span", { class: "badge good" }, h("span", { class: "dot" }), t("2fa.on"))
      : h("button", { class: "btn sm", disabled: !ready, onclick: () => setupTwofa(m, done) }, t("2fa.use")));
  return h("div", { class: "list" },
    row("totp", "phone", true, ""),
    tgOn ? row("telegram", "send", !!u.telegram, t("2fa.needTelegram")) : null,
    row("email", "mail", !!(u.email && u.verified), t("2fa.needEmail")));
}
async function setupTwofa(method, done) {
  let r;
  try { r = await api("POST", "auth/2fa/setup", { method }); } catch (e) { toast(errText(e), true); return; }
  const code = h("input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, required: true, placeholder: "000000", class: "code-in" });
  const body = h("div", { class: "stack" },
    method === "totp" ? h("div", { class: "stack tight" }, h("p", { class: "small" }, t("2fa.scan")),
      h("div", { class: "qr-box", html: qrSvg(r.url, { ecl: "M", px: 4 }) }),
      h("p", { class: "tiny muted" }, t("2fa.manual"), " ", h("code", { class: "mono" }, r.secret.replace(/(.{4})/g, "$1 ").trim())))
      : h("p", { class: "small" }, t(`auth.code.${method}`)),
    field(t("auth.code"), code));
  const ok = await formDialog(t(`2fa.${method}`), body, () => api("POST", "auth/2fa/confirm", { challenge: r.challenge, code: code.value }), { ok: t("2fa.turnOn") });
  if (!ok) return;
  await showRecovery(ok.recovery);
  S.me = await api("GET", "auth/me");
  done();
}
function showRecovery(codes) {
  const text = codes.join("\n");
  return dialog((close) => h("div", { class: "stack" }, h("h2", {}, t("2fa.recoveryTitle")), h("p", { class: "small" }, t("2fa.recoveryText")),
    h("pre", { class: "recovery" }, text),
    h("div", { class: "dlg-foot" },
      h("button", { type: "button", class: "btn", onclick: () => { navigator.clipboard?.writeText(text); toast(t("ui.copied")); } }, icon("copy", "sm"), t("ui.copy")),
      h("button", { type: "button", class: "btn primary", onclick: () => close(true) }, t("2fa.saved")))));
}
function twofaCard(u) {
  const passwordAsk = (title, call) => async () => {
    const pw = h("input", { type: "password", autocomplete: "current-password" });
    return formDialog(title, u.hasPassword ? field(t("prof.currentPassword"), pw) : h("p", {}, t("ui.sure")), () => call(pw.value), { danger: true });
  };
  return h("div", { class: "card stack" }, h("h2", {}, t("prof.twofa")), h("p", { class: "small muted" }, t("prof.twofaText")),
    twofaMethods(() => go("#/profile")),
    u.twofa ? h("div", { class: "row" },
      h("button", { class: "btn sm", onclick: async () => { const r = await passwordAsk(t("2fa.newCodes"), (p) => api("POST", "auth/recovery", { password: p }))(); if (r) showRecovery(r.codes); } }, icon("key", "sm"), t("2fa.newCodes")),
      h("button", { class: "btn sm danger-ghost", onclick: async () => { if (await passwordAsk(t("2fa.off"), (p) => api("POST", "auth/2fa/off", { password: p }))()) { S.me = await api("GET", "auth/me"); go("#/profile"); } } }, t("2fa.off"))) : null);
}

function telegramCard(u) {
  if (!S.cfg?.auth?.telegram?.on) return null;
  return h("div", { class: "card stack" }, h("h2", {}, "Telegram"),
    h("p", { class: "small muted" }, t("tg.text", { bot: `@${S.cfg.auth.telegram.username}` })),
    u.telegram ? h("div", { class: "row" }, h("span", { class: "badge good" }, h("span", { class: "dot" }), `@${u.telegram}`),
      h("button", { class: "btn sm", onclick: async () => { if (await act(() => api("DELETE", "auth/telegram"), t("ui.removed"))) { S.me = await api("GET", "auth/me"); go("#/profile"); } } }, t("prof.unlink")))
      : h("div", {}, telegramButton(), h("p", { class: "tiny faint", style: "margin-top:6px" }, t("tg.after"))));
}

async function linksCard(route) {
  let d;
  try { d = await api("GET", "auth/links"); } catch { return null; }
  if (!d.providers.length && !d.items.length) return null;
  const has = new Map(d.items.map((x) => [x.provider, x]));
  const msg = route?.query?.get("oauth");
  return h("div", { class: "card stack" }, h("h2", {}, t("prof.links")), h("p", { class: "small muted" }, t("prof.linksHint")),
    msg ? h("div", { class: `note ${msg === "linked" ? "good" : "bad"}` }, t(`auth.oauth.${msg}`)) : null,
    h("div", { class: "list" }, [...new Set([...d.providers, ...has.keys()])].map((p) => h("div", { class: "list-item" },
      h("span", { class: "grow" }, h("div", { class: "t1" }, t(`auth.prov.${p}`)), h("div", { class: "t2" }, has.get(p)?.email ?? t("prof.notLinked"))),
      has.has(p) ? h("button", { class: "btn sm", onclick: async () => { if (await act(() => api("DELETE", `auth/links/${p}`), t("ui.removed"))) go("#/profile"); } }, t("prof.unlink"))
        : h("a", { class: "btn sm", href: `/api/auth/oauth/${p}/start?link=1` }, t("prof.link"))))));
}

async function sessionsCard() {
  const [s, l] = await Promise.all([api("GET", "auth/sessions").catch(() => ({ items: [] })), api("GET", "auth/log").catch(() => ({ items: [] }))]);
  const dev = (ua) => (/mobile|android|iphone/i.test(ua ?? "") ? t("prof.phone") : /windows|mac|linux/i.test(ua ?? "") ? t("prof.computer") : t("prof.device"));
  return h("div", { class: "card stack" }, h("h2", {}, t("prof.sessions")),
    h("div", { class: "list" }, s.items.map((x) => h("div", { class: "list-item" },
      h("span", { class: "grow" }, h("div", { class: "t1" }, dev(x.ua), " · ", t(`auth.method.${x.method}`)), h("div", { class: "t2" }, `${x.ip ?? ""} · ${ago(x.lastAt ?? x.createdAt)}`)),
      x.current ? h("span", { class: "badge accent" }, t("prof.thisDevice")) : h("button", { class: "btn sm", onclick: async () => { if (await act(() => api("DELETE", `auth/sessions/${x.id}`), t("prof.signedOut"))) go("#/profile"); } }, t("prof.signOutDevice"))))),
    l.items.length ? h("details", {}, h("summary", { class: "small" }, t("prof.authLog")),
      h("table", { class: "t small keep" }, h("tbody", {}, l.items.map((x) => h("tr", {}, h("td", {}, fmtDate(x.at, true)), h("td", {}, t(`auth.ev.${x.event.split(":")[0]}`), " ", x.event.split(":").slice(1).join(" ")), h("td", { class: "faint" }, x.ip)))))) : null);
}

/** Notices outside the site: by e-mail or Telegram, and which kinds. */
function noticePrefsCard(u) {
  const p = S.boot?.prefs ?? {};
  const pref = { on: p.mail?.on !== false, via: p.mail?.via ?? "email", off: new Set(p.mail?.off ?? []) };
  const kinds = Object.keys(NOTICE_KINDS).filter((k) => k !== "signup_pending" && k !== "support_new" || S.me.user.kind === "admin");
  const save = () => act(() => books("PUT", "prefs", { mail: { on: pref.on, via: pref.via, off: [...pref.off] } }), t("ui.saved"));
  const tgOn = !!S.cfg?.auth?.telegram?.on && !!u.telegram;
  return h("div", { class: "card stack" }, h("h2", {}, t("prof.mail")),
    mode.local ? h("p", { class: "small muted" }, t("prof.mailDemo")) : null,
    h("label", { class: "check" }, h("input", { type: "checkbox", checked: pref.on, onchange: (e) => { pref.on = e.target.checked; save(); } }), h("span", {}, t("prof.mailOn"), h("small", {}, t("prof.mailOnHint")))),
    tgOn ? h("div", { class: "seg" }, ["email", "telegram"].map((v) => h("button", { type: "button", class: pref.via === v ? "on" : "", onclick: (e) => { pref.via = v; e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget)); save(); } }, v === "email" ? t("auth.byEmail") : t("auth.byTelegram")))) : null,
    h("div", { class: "chips" }, kinds.map((k) => h("label", { class: `chip${pref.off.has(k) ? "" : " on"}` }, h("input", { type: "checkbox", checked: !pref.off.has(k), style: "display:none", onchange: (e) => { if (e.target.checked) pref.off.delete(k); else pref.off.add(k); e.target.parentElement.classList.toggle("on", e.target.checked); save(); } }), t(`ntc.k.${k}`)))));
}
