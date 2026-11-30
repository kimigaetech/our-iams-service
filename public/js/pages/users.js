// Accounts: administrators and staff, sign-ups waiting for approval, the permissions of each person and the
// templates of permissions.
import { h, icon, field, select, formDialog, confirmDialog, toast, avatar, ago, l10nInput, dialog } from "../ui.js";
import { t, L } from "../i18n.js";
import { api, books, mode } from "../api.js";
import { S, go, act, loadBoot, siteOptions, siteName } from "../state.js";
import { PERM_GROUPS, STAFF_PERMS } from "/shared/model.js";
import { passwordInput, pwError } from "./account.js";

const templates = () => S.boot.settings.templates ?? [];
const tplName = (id) => L(templates().find((x) => x.id === id)?.name) || "";
const chosenOf = (box) => [...box.querySelectorAll("input:checked")].map((i) => i.value);

/** Checkboxes of staff permissions in groups; a template fills them. */
export function permsEditor(perms = []) {
  const on = new Set(perms);
  const box = h("div", { class: "perm-groups" }, Object.entries(PERM_GROUPS).map(([g, list]) => h("div", { class: "perm-group" },
    h("div", { class: "eyebrow" }, t(`permg.${g}`)),
    list.map((p) => h("label", { class: "check" }, h("input", { type: "checkbox", value: p, checked: on.has(p) }), h("span", {}, t(`perm.${p}`), h("small", {}, t(`perm.${p}.d`))))))));
  return { el: box, value: () => chosenOf(box), set: (list) => box.querySelectorAll("input").forEach((i) => { i.checked = list.includes(i.value); }) };
}
function sitesChips(sel = []) {
  const box = h("div", { class: "chips wrap" }, siteOptions().map(([id, label]) => h("label", { class: `chip${sel.includes(id) ? " on" : ""}` },
    h("input", { type: "checkbox", value: id, checked: sel.includes(id), style: "display:none", onchange: (e) => e.target.parentElement.classList.toggle("on", e.target.checked) }), label)));
  return { el: box, value: () => chosenOf(box), set: (list) => box.querySelectorAll("input").forEach((i) => { i.checked = list.includes(i.value); i.parentElement.classList.toggle("on", i.checked); }) };
}

// ---------- the list ----------
export async function accountsTab() {
  const [{ items }, server] = await Promise.all([books("GET", "members"), mode.local ? Promise.resolve({ items: [] }) : api("GET", "admin/accounts").catch(() => ({ items: [] }))]);
  const acc = new Map(server.items.map((x) => [x.id, x]));
  const me = S.me.user.id;
  const pending = items.filter((m) => m.pending);
  const rest = items.filter((m) => !m.pending).sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "admin" ? -1 : 1));
  const channels = (m) => {
    const a = acc.get(m.id);
    if (!a) return null;
    return h("span", { class: "row", style: "gap:4px" },
      a.email ? h("span", { class: `tag${a.verified ? "" : " faint"}`, title: a.email }, icon("mail", "sm")) : null,
      a.tg_name ? h("span", { class: "tag", title: `@${a.tg_name}` }, icon("send", "sm")) : null,
      a.twofa ? h("span", { class: "tag", title: t(`2fa.${a.twofa}`) }, icon("shield", "sm")) : null);
  };
  return h("div", { class: "stack" },
    h("div", { class: "row", style: "justify-content:space-between" }, h("p", { class: "muted small grow" }, t("acc.hint")),
      h("button", { class: "btn primary", onclick: () => accountDialog(null) }, icon("plus"), t("acc.add"))),
    pending.length ? h("div", { class: "card stack" }, h("div", { class: "card-head", style: "margin:0" }, h("h2", {}, t("acc.pending")), h("span", { class: "badge warn" }, pending.length)),
      h("div", { class: "list" }, pending.map((m) => h("div", { class: "list-item wrap" }, avatar(m.name, "sm"),
        h("span", { class: "grow" }, h("div", { class: "t1" }, m.name, " ", h("span", { class: "mono faint small" }, m.login)), h("div", { class: "t2" }, t("acc.asked", { template: tplName(m.template) || "—", ago: ago(m.createdAt) }))),
        h("button", { class: "btn sm primary", onclick: async () => { if (await act(() => books("PATCH", `members/${m.id}`, { approve: true }), t("acc.approved"))) { await loadBoot(); go("#/settings/users"); } } }, icon("check", "sm"), t("acc.approve")),
        h("button", { class: "btn sm", onclick: () => accountDialog(m, { approve: true }) }, t("acc.approveEdit")),
        h("button", { class: "btn sm ghost", title: t("acc.decline"), onclick: () => remove(m) }, icon("x", "sm")))))) : null,
    h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("acc.person")), h("th", {}, t("acc.kind")), h("th", {}, t("acc.perms")), h("th", {}, t("mem.sites")), h("th", {}, t("acc.channels")), h("th", {}, t("acc.seen")), h("th", {}))),
      h("tbody", {}, rest.map((m) => h("tr", { class: "link", onclick: () => accountDialog(m) },
        h("td", {}, h("div", { class: "cell-main" }, avatar(m.name, "sm"), h("span", {}, h("div", { class: "t1" }, m.name, m.id === me ? h("span", { class: "tag", style: "margin-left:6px" }, t("mem.you")) : null), h("div", { class: "t2 mono" }, m.login)))),
        h("td", {}, m.active === false ? h("span", { class: "badge mute" }, t("mem.disabled")) : h("span", { class: `badge ${m.kind === "admin" ? "accent" : "info"}` }, t(`kind.${m.kind}`))),
        h("td", { class: "small" }, m.kind === "admin" ? t("acc.allPerms") : tplName(m.template) ? tplName(m.template) : t("acc.permsN", { n: m.perms?.length ?? 0 })),
        h("td", { class: "small" }, m.sites?.length ? m.sites.map(siteName).join(", ") : t("mem.allSites")),
        h("td", {}, channels(m)),
        h("td", { class: "small muted" }, acc.get(m.id)?.last_seen ? ago(acc.get(m.id).last_seen) : "—"),
        h("td", { class: "right" }, h("button", { class: "btn sm", onclick: (e) => { e.stopPropagation(); accountDialog(m); } }, icon("edit", "sm"), t("ui.edit"))))))))));
}

async function remove(m) {
  if (!(await confirmDialog(t(m.pending ? "acc.declineQ" : "mem.removeQ", { name: m.name }), { danger: true, ok: t(m.pending ? "acc.decline" : "ui.remove") }))) return false;
  if (await act(() => books("DELETE", `members/${m.id}`), t("ui.removed"))) { await loadBoot(); go("#/settings/users"); return true; }
  return false;
}

// ---------- one account ----------
export async function accountDialog(m, { approve = false } = {}) {
  const isNew = !m;
  const name = h("input", { value: m?.name ?? "", required: true, placeholder: t("ph.personName") });
  const login = h("input", { value: m?.login ?? "", required: true, disabled: !isNew, pattern: "[a-z0-9][a-z0-9._\\-]{1,39}", spellcheck: "false", autocapitalize: "none", placeholder: t("ph.newLogin") });
  const email = h("input", { type: "email", value: m?.email ?? "", disabled: !isNew, placeholder: "name@company.ge" });
  const kind = select("kind", [["staff", t("kind.staff")], ["admin", t("kind.admin")]], m?.kind ?? "staff", { disabled: m?.id === S.me.user.id });
  const tpl = select("template", [["", t("acc.custom")], ...templates().map((x) => [x.id, L(x.name)])], m?.template ?? (isNew ? "storekeeper" : ""));
  const perms = permsEditor(m ? m.perms : templates().find((x) => x.id === tpl.value)?.perms ?? []);
  const sites = sitesChips(m?.sites ?? []);
  const emp = select("emp", [["", "—"], ...S.boot.employees.map((e) => [e.id, e.name])], m?.employeeId ?? "");
  const active = h("input", { type: "checkbox", checked: m ? m.active !== false : true, disabled: m?.id === S.me.user.id });
  tpl.addEventListener("change", () => { const x = templates().find((y) => y.id === tpl.value); if (x) { perms.set(x.perms); if (x.sites?.length) sites.set(x.sites); } });
  perms.el.addEventListener("change", () => { const x = templates().find((y) => y.id === tpl.value); if (x && (x.perms.length !== perms.value().length || x.perms.some((p) => !perms.value().includes(p)))) tpl.value = ""; });
  const staffPart = h("div", { class: "stack wide" }, field(t("acc.template"), tpl, { hint: t("acc.templateHint") }), field(t("acc.perms"), perms.el), field(t("mem.sites"), sites.el, { hint: t("mem.sitesHint") }));
  const drawKind = () => staffPart.classList.toggle("hidden", kind.value === "admin");
  kind.addEventListener("change", drawKind);
  drawKind();
  // A new account: a password now, or an invitation link (by e-mail when there is an address).
  let howNew = "invite";
  const pw = passwordInput({ who: () => ({ email: email.value, name: name.value, login: login.value }) });
  pw.input.required = false;
  const pwBox = h("div", { class: "hidden" }, field(t("auth.password"), pw.el));
  const sendInvite = h("input", { type: "checkbox", checked: true });
  const how = isNew && !mode.local ? h("div", { class: "stack tight wide" }, h("div", { class: "seg" }, ["invite", "password"].map((v) => h("button", { type: "button", class: v === howNew ? "on" : "", onclick: (e) => {
    howNew = v;
    e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget));
    pwBox.classList.toggle("hidden", v !== "password");
    pw.input.required = v === "password";
  } }, t(`acc.how.${v}`)))), pwBox, h("label", { class: "check" }, sendInvite, h("span", {}, t("acc.sendInvite")))) : null;
  const extra = !isNew && !mode.local && !m.pending ? serverActions(m) : null;
  const body = h("div", { class: "form-grid" },
    field(t("emp.name"), name, { req: true }), field(t("auth.newLogin"), login, { req: true, hint: isNew ? t("auth.loginRule") : null }),
    field(t("auth.emailOptional"), email), field(t("acc.kind"), kind, { hint: t("acc.kindHint") }),
    staffPart, field(t("mem.employee"), emp, { hint: t("mem.employeeHint") }), how,
    m && !m.pending ? h("label", { class: "check wide" }, active, h("span", {}, t("mem.active"), h("small", {}, t("acc.activeHint")))) : null,
    extra,
    m && !m.pending && m.id !== S.me.user.id ? h("div", { class: "wide" }, h("button", { type: "button", class: "btn sm danger-ghost", onclick: async (e) => { if (await remove(m)) { const d = e.target.closest("dialog"); d.close(); d.remove(); } } }, icon("trash", "sm"), t("mem.remove"))) : null);
  const r = await formDialog(isNew ? t("acc.add") : approve ? t("acc.approveTitle") : m.name, body, async () => {
    const data = { name: name.value, kind: kind.value, template: tpl.value || null, perms: perms.value(), sites: sites.value(), employeeId: emp.value || null };
    if (isNew) {
      try { return await books("POST", "members", { ...data, login: login.value.trim().toLowerCase(), email: email.value, password: howNew === "password" ? pw.input.value : "", sendInvite: sendInvite.checked }); }
      catch (e) { throw Object.assign(new Error(pwError(e)), { message: pwError(e) }); }
    }
    return books("PATCH", `members/${m.id}`, approve ? { ...data, approve: true } : { ...data, active: active.checked });
  }, { wide: true, ok: approve ? t("acc.approve") : isNew ? t("acc.create") : t("ui.save") });
  if (!r) return;
  await loadBoot();
  if (r.inviteUrl) await showLink(t("acc.inviteTitle"), t(email.value && sendInvite.checked ? "acc.inviteSent" : "acc.inviteText", { login: r.login }), r.inviteUrl);
  else toast(t("ui.saved"));
  go("#/settings/users");
}

/** What only the server does with an account: a new password, an invitation or reset link, signing out. */
function serverActions(m) {
  const btn = (ic, label, fn) => h("button", { type: "button", class: "btn sm", onclick: fn }, icon(ic, "sm"), label);
  return h("div", { class: "row wide" },
    btn("key", t("mem.setPassword"), async () => {
      const pw = passwordInput({ who: () => ({ name: m.name, login: m.login }) });
      await formDialog(t("mem.setPassword"), h("div", { class: "stack" }, h("p", { class: "small muted" }, t("mem.setPasswordHint", { login: m.login })), field(t("auth.newPassword"), pw.el)),
        async () => { try { await api("POST", `admin/accounts/${m.id}/password`, { password: pw.input.value }); toast(t("ui.saved")); return true; } catch (e) { throw Object.assign(new Error(pwError(e)), { message: pwError(e) }); } });
    }),
    btn("link", t("acc.resetLink"), async () => { const r = await act(() => api("POST", `admin/accounts/${m.id}/reset`)); if (r) showLink(t("acc.resetLink"), t("acc.resetLinkText", { login: m.login }), r.resetUrl); }),
    btn("logout", t("acc.signOut"), () => act(() => api("POST", `admin/accounts/${m.id}/signout`), t("prof.signedOut"))));
}

function showLink(title, text, url) {
  return dialog((close) => h("div", { class: "stack" }, h("h2", {}, title), h("p", {}, text),
    h("input", { value: url, readonly: true, onclick: (e) => e.target.select() }),
    h("div", { class: "dlg-foot" },
      h("button", { type: "button", class: "btn", onclick: () => { navigator.clipboard?.writeText(url); toast(t("ui.copied")); } }, icon("copy", "sm"), t("ui.copy")),
      h("button", { type: "button", class: "btn primary", onclick: () => close(true) }, t("ui.done")))));
}
export { showLink };

// ---------- templates ----------
export async function templatesTab() {
  const list = structuredClone(templates());
  const save = async () => { if (await act(() => books("PUT", "settings", { templates: list }), t("ui.saved"))) { await loadBoot(); go("#/settings/templates"); } };
  const edit = async (x) => {
    const name = l10nInput(x?.name ?? {}, { required: true, placeholder: t("tpl.namePh") });
    const perms = permsEditor(x?.perms ?? []);
    const sites = sitesChips(x?.sites ?? []);
    const r = await formDialog(x ? L(x.name) : t("tpl.new"), h("div", { class: "stack" }, field(t("ui.name"), name.el, { req: true }), field(t("acc.perms"), perms.el), field(t("tpl.sites"), sites.el, { hint: t("tpl.sitesHint") })),
      () => ({ id: x?.id ?? `t${Date.now().toString(36)}`, name: name.value(), perms: perms.value(), sites: sites.value() }), { wide: true });
    if (!r) return;
    const i = list.findIndex((y) => y.id === r.id);
    if (i >= 0) list[i] = r; else list.push(r);
    await save();
  };
  const count = (p) => (p.length === STAFF_PERMS.length ? t("acc.allStaffPerms") : t("acc.permsN", { n: p.length }));
  return h("div", { class: "stack" },
    h("div", { class: "row", style: "justify-content:space-between" }, h("p", { class: "muted small grow" }, t("tpl.hint")), h("button", { class: "btn primary", onclick: () => edit(null) }, icon("plus"), t("tpl.new"))),
    h("div", { class: "card flush" }, h("div", { class: "list", style: "padding:0 var(--pad)" }, list.map((x) => h("div", { class: "list-item" },
      h("span", { class: "ic accent" }, icon("shield")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, L(x.name)), h("div", { class: "t2" }, count(x.perms), x.perms.length ? ` · ${x.perms.slice(0, 6).map((p) => t(`perm.${p}`)).join(", ")}${x.perms.length > 6 ? "…" : ""}` : "")),
      h("button", { class: "btn sm", onclick: () => edit(x) }, icon("edit", "sm"), t("ui.edit")),
      h("button", { class: "btn sm ghost", title: t("ui.remove"), onclick: async () => { if (await confirmDialog(t("tpl.removeQ", { name: L(x.name) }), { danger: true })) { list.splice(list.indexOf(x), 1); await save(); } } }, icon("trash", "sm")))))));
}
