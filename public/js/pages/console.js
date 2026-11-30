// The console of the platform's team: every organization with its owner, plans and overrides, invoices and
// payments, the content of the site, legal documents, the team, payment providers, cells and the log.
import { h, icon, field, select, fmtDate, toast, errText, formDialog, confirmDialog, empty, l10nInput, avatar } from "../ui.js";
import { t, L } from "../i18n.js";
import { api } from "../api.js";
import { S, go, act } from "../state.js";
import { money, statusBadge, usageBar, limitText } from "../platform.js";
import { invoiceTable, invoiceView } from "./client.js";
import { LIMITS, FEATURES, CURRENCIES } from "/shared/plans.js";

const can = (r) => S.me.rights.includes(r);
const head = (title, sub, ...acts) => h("div", { class: "page-head" }, h("div", {}, h("h1", {}, title), sub ? h("p", { class: "sub" }, sub) : null), acts.length ? h("div", { class: "row" }, acts) : null);
const sum = (obj) => Object.entries(obj ?? {}).map(([c, v]) => money(v, c)).join(" · ") || "—";
const kpi = (k, v, s, tone = "", href) => h(href ? "a" : "div", { class: `kpi ${tone}`, href }, h("div", { class: "k" }, k), h("div", { class: "v" }, v), s ? h("div", { class: "s" }, s) : null);

// ---------- dashboard ----------
export async function dashboard() {
  const s = await api("GET", "console/stats");
  const st = s.orgs ?? {};
  return h("div", { class: "page" },
    head(t("con.n.dash"), t("con.dashSub")),
    h("div", { class: "kpis" },
      kpi(t("con.mrr"), sum(s.mrr), t("con.mrrHint"), "accent"),
      kpi(t("con.revenue30"), sum(s.revenue30), t("con.revenue30Hint"), "good", "#/console/payments"),
      kpi(t("con.openInv"), sum(s.open), t("con.openInvHint"), "warn", "#/console/invoices?status=open"),
      kpi(t("con.accounts"), s.accounts, t("con.newOrgs30", { n: s.newOrgs30 }), "info", "#/console/accounts"),
      kpi(t("con.conversion"), s.conversion90 === null ? "—" : `${s.conversion90}%`, t("con.conversionHint"), ""),
      kpi(t("con.supportOpen"), s.support, t("nav.support"), s.support ? "warn" : "", "#/support")),
    h("div", { class: "cols cols-2-1" },
      h("div", { class: "card stack" }, h("div", { class: "row", style: "justify-content:space-between" }, h("h2", {}, t("con.recent")), h("a", { href: "#/console/orgs" }, t("ui.all"))),
        orgTable(s.recent)),
      h("div", { class: "card stack" }, h("h2", {}, t("con.byStatus")),
        h("div", { class: "stack tight" }, ["trial", "active", "past_due", "readonly", "suspended"].map((x) => h("a", { class: "row", style: "justify-content:space-between", href: `#/console/orgs?status=${x}` }, statusBadge(x), h("b", { class: "num" }, st[x] ?? 0)))),
        h("h3", {}, t("con.byRegion")),
        h("div", { class: "stack tight" }, ["US", "EU", "GE"].map((r) => h("a", { class: "row", style: "justify-content:space-between", href: `#/console/orgs?region=${r}` }, h("span", {}, t(`region.${r}`)), h("b", { class: "num" }, s.regions?.[r] ?? 0)))))));
}

// ---------- organizations ----------
function orgTable(list) {
  if (!list?.length) return h("p", { class: "small muted" }, t("con.noOrgs"));
  return h("div", { class: "table-wrap" }, h("table", { class: "t" },
    h("thead", {}, h("tr", {}, h("th", {}, t("con.org")), h("th", {}, t("con.owner")), h("th", {}, t("con.region")), h("th", {}, t("pl.plan")), h("th", {}, t("pl.status")), h("th", { class: "num" }, t("lim.units")), h("th", {}, t("con.until")))),
    h("tbody", {}, list.map((o) => h("tr", { class: "click", onclick: () => go(`#/console/orgs/${o.id}`) },
      h("td", {}, h("a", { href: `#/console/orgs/${o.id}` }, h("b", {}, o.name)), h("div", { class: "tiny faint mono" }, `#${o.n}${o.slug ? ` · ${o.slug}` : ""}`)),
      h("td", {}, o.owner?.name ?? "—", h("div", { class: "tiny faint" }, o.owner?.email ?? "")),
      h("td", {}, o.region), h("td", {}, L(o.planName)), h("td", {}, statusBadge(o.status)),
      h("td", { class: "num" }, `${o.usage?.units ?? 0} / ${limitText("units", o.limits?.units)}`),
      h("td", { class: "small" }, fmtDate(o.status === "trial" ? o.trialUntil : o.periodEnd)))))));
}
export async function orgs(route) {
  const q = route.query;
  const params = new URLSearchParams();
  for (const k of ["status", "region", "q"]) if (q.get(k)) params.set(k, q.get(k));
  const { items } = await api("GET", `console/orgs?${params}`);
  const search = h("input", { type: "search", value: q.get("q") ?? "", placeholder: t("con.searchOrgs"), onkeydown: (e) => { if (e.key === "Enter") apply(); } });
  const status = select("status", [["", t("con.anyStatus")], ...["trial", "active", "past_due", "readonly", "suspended", "deleted"].map((x) => [x, t(`ost.${x}`)])], q.get("status") ?? "");
  const region = select("region", [["", t("con.anyRegion")], ["US", t("region.US")], ["EU", t("region.EU")], ["GE", t("region.GE")]], q.get("region") ?? "");
  const apply = () => { const p = new URLSearchParams(); if (search.value) p.set("q", search.value); if (status.value) p.set("status", status.value); if (region.value) p.set("region", region.value); go(`#/console/orgs?${p}`); };
  status.onchange = apply; region.onchange = apply;
  return h("div", { class: "page" }, head(t("con.n.orgs"), t("con.orgsSub", { n: items.length })),
    h("div", { class: "row wrap filters" }, search, status, region),
    h("div", { class: "card flush" }, items.length ? orgTable(items) : empty("store", t("con.noOrgs"))));
}

export async function org(route) {
  const o = await api("GET", `console/orgs/${route.params[0]}`);
  const reload = () => go(`#/console/orgs/${o.id}?keep=1`);
  const supportOpen = o.supportUntil && o.supportUntil > Date.now();
  return h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("div", {}, h("div", { class: "crumbs" }, h("a", { href: "#/console/orgs" }, t("con.n.orgs")), " › "), h("h1", {}, o.name), h("p", { class: "sub mono" }, `#${o.n} · ${o.region} · ${t("con.cell")} ${o.cell}`)),
      h("div", { class: "row" }, statusBadge(o.status),
        can("support") ? h(supportOpen ? "a" : "button", { class: `btn${supportOpen ? " primary" : ""}`, href: supportOpen ? `/api/console/orgs/${o.id}/support` : null, disabled: !supportOpen, title: supportOpen ? t("con.supportUntil", { date: fmtDate(o.supportUntil, true) }) : t("con.supportClosed") }, icon("shield"), t("con.enterSupport")) : null,
        h("button", { class: "btn", onclick: async () => { await act(() => api("POST", `console/orgs/${o.id}/usage`)); reload(); } }, icon("rotate"), t("con.refresh")))),
    h("div", { class: "cols cols-2-1" },
      h("div", { class: "stack" },
        h("div", { class: "card stack" }, h("h2", {}, t("pl.subscription")),
          h("div", { class: "facts" },
            h("div", { class: "fact" }, h("div", { class: "k" }, t("con.owner")), h("div", { class: "v" }, h("a", { href: `#/console/accounts/${o.owner?.id}` }, o.owner?.name), h("div", { class: "tiny faint" }, o.owner?.email))),
            h("div", { class: "fact" }, h("div", { class: "k" }, t("pl.plan")), h("div", { class: "v" }, L(o.planName), " · ", t(`pl.per.${o.period}`))),
            h("div", { class: "fact" }, h("div", { class: "k" }, t("pl.price")), h("div", { class: "v" }, money(o.price, o.currency))),
            h("div", { class: "fact" }, h("div", { class: "k" }, t("pl.trialEnds")), h("div", { class: "v" }, fmtDate(o.trialUntil))),
            h("div", { class: "fact" }, h("div", { class: "k" }, t("pl.paidUntil")), h("div", { class: "v" }, fmtDate(o.periodEnd), o.cancelAtEnd ? h("div", { class: "tiny warn-text" }, t("con.cancelAtEnd")) : null)),
            h("div", { class: "fact" }, h("div", { class: "k" }, t("con.created")), h("div", { class: "v" }, fmtDate(o.createdAt)))),
          can("billing") || can("orgs") ? h("div", { class: "row wrap" },
            can("billing") ? h("button", { class: "btn", onclick: () => editTerms(o).then((r) => r && reload()) }, icon("edit"), t("con.editTerms")) : null,
            can("orgs") ? h("button", { class: "btn", onclick: () => setStatus(o).then((r) => r && reload()) }, t("con.changeStatus")) : null,
            can("billing") ? h("button", { class: "btn", onclick: () => manualInvoice(o).then((r) => r && reload()) }, icon("plus"), t("con.manualInvoice")) : null,
            can("orgs") ? h("a", { class: "btn ghost", href: `/api/console/orgs/${o.id}/export` }, icon("download"), t("con.export")) : null,
            S.me.user.role === "owner" ? h("button", { class: "btn danger ghost", onclick: async () => {
              if (await confirmDialog(t("con.deleteConfirm", { name: o.name }), { danger: true, ok: t("ui.delete") }) && await act(() => api("POST", `console/orgs/${o.id}/delete`), t("ui.removed"))) go("#/console/orgs");
            } }, icon("trash"), t("ui.delete")) : null) : null),
        h("div", { class: "card stack" }, h("div", { class: "row", style: "justify-content:space-between" }, h("h2", {}, t("con.overrides")), can("billing") ? h("button", { class: "btn sm", onclick: () => overridesDialog(o.overrides, t("con.orgOverrides")).then(async (v) => { if (v && await act(() => api("PATCH", `console/orgs/${o.id}`, { overrides: v }), t("ui.saved"))) reload(); }) }, icon("edit"), t("ui.edit")) : null),
          overridesView(o.overrides), Object.keys(o.accountOverrides ?? {}).length ? h("div", { class: "stack tight" }, h("div", { class: "eyebrow" }, t("con.accountOverrides")), overridesView(o.accountOverrides)) : null),
        h("div", { class: "card stack" }, h("h2", {}, t("pl.invoices")), o.invoices.length ? invoiceTable(o.invoices, "#/console/invoices/") : h("p", { class: "small muted" }, t("pl.noInvoices")))),
      h("div", { class: "stack" },
        h("div", { class: "card stack" }, h("h2", {}, t("pl.usage")), h("div", { class: "stack tight" }, o.rows.map(usageBar)),
          h("div", { class: "chips" }, Object.entries(o.features).map(([f, on]) => h("span", { class: `chip${on ? "" : " off"}` }, on ? icon("check", "sm") : icon("x", "sm"), t(`feature.${f}`)))),
          o.usageAt ? h("p", { class: "tiny faint" }, t("pl.usageAt", { date: fmtDate(o.usageAt, true) })) : null),
        h("div", { class: "card stack" }, h("h2", {}, t("con.log")), o.log.length ? h("div", { class: "stack tight" }, o.log.map(logRow)) : h("p", { class: "small muted" }, t("con.noLog"))))));
}
const logRow = (l) => h("div", { class: "small" }, h("span", { class: "faint" }, fmtDate(l.at, true)), " · ", h("b", {}, l.staff_name ?? "—"), " · ", t(`clog.${l.action}`), l.data ? h("span", { class: "faint mono tiny" }, ` ${l.data.slice(0, 120)}`) : null);

async function editTerms(o) {
  const plans = (await api("GET", "console/plans")).items;
  const plan = select("plan", plans.map((p) => [p.id, `${L(p.name)}${p.public ? "" : ` (${t("con.private")})`}${p.archived ? ` (${t("con.archived")})` : ""}`]), o.plan);
  const period = select("period", [["m", t("pl.per.m")], ["y", t("pl.per.y")]], o.period);
  const trial = h("input", { type: "date", value: o.trialUntil ? new Date(o.trialUntil).toISOString().slice(0, 10) : "" });
  const end = h("input", { type: "date", value: o.periodEnd ? new Date(o.periodEnd).toISOString().slice(0, 10) : "" });
  const ms = (v) => (v ? Date.parse(`${v}T23:59:59Z`) : null);
  return formDialog(t("con.editTerms"), h("div", { class: "form-grid" }, field(t("pl.plan"), plan), field(t("pl.period"), period), field(t("pl.trialEnds"), trial), field(t("pl.paidUntil"), end)),
    () => api("PATCH", `console/orgs/${o.id}`, { plan: plan.value, period: period.value, trialUntil: ms(trial.value), periodEnd: ms(end.value) }));
}
async function setStatus(o) {
  const st = select("status", ["trial", "active", "past_due", "readonly", "suspended"].map((x) => [x, t(`ost.${x}`)]), o.status);
  return formDialog(t("con.changeStatus"), h("div", { class: "stack" }, h("p", { class: "small muted" }, t("con.statusHint")), field(t("pl.status"), st)),
    () => api("PATCH", `console/orgs/${o.id}`, { status: st.value }));
}
async function manualInvoice(o) {
  const text = h("input", { required: true, placeholder: t("con.lineText") });
  const amount = h("input", { type: "number", step: "0.01", min: "0.01", required: true });
  const note = h("input", {});
  const send = h("input", { type: "checkbox", checked: true });
  return formDialog(t("con.manualInvoice"), h("div", { class: "stack" },
    field(t("inv.item"), text, { req: true }), field(`${t("inv.amount")} (${o.currency})`, amount, { req: true }), field(t("con.note"), note),
    h("label", { class: "check" }, send, h("span", {}, t("con.sendInvoice")))),
  () => api("POST", "console/billing/invoices", { orgId: o.id, lines: [{ text: text.value, amount: Math.round(Number(amount.value) * 100) }], note: note.value, send: send.checked }));
}

/** Overrides as a short list. */
function overridesView(ov) {
  const rows = [];
  for (const [k, v] of Object.entries(ov?.limits ?? {})) rows.push([t(`lim.${k}`), limitText(k, v)]);
  for (const [f, v] of Object.entries(ov?.features ?? {})) rows.push([t(`feature.${f}`), v ? t("ui.yes") : t("ui.no")]);
  for (const [c, p] of Object.entries(ov?.prices ?? {})) for (const [per, v] of Object.entries(p)) rows.push([`${t("pl.price")} ${c} / ${t(`pl.per1.${per}`)}`, money(v, c)]);
  if (ov?.discount !== undefined) rows.push([t("con.discount"), `${ov.discount}%`]);
  if (ov?.trialDays !== undefined) rows.push([t("con.trialDays"), ov.trialDays]);
  if (!rows.length && !ov?.note) return h("p", { class: "small muted" }, t("con.noOverrides"));
  return h("div", { class: "stack tight" }, rows.map(([k, v]) => h("div", { class: "row small", style: "justify-content:space-between" }, h("span", { class: "muted" }, k), h("b", {}, v))), ov?.note ? h("p", { class: "tiny faint" }, ov.note) : null);
}
/** The editor of overrides: an empty box keeps the plan's value. */
function overridesDialog(ov = {}, title) {
  const lim = Object.fromEntries(LIMITS.map((k) => [k, h("input", { type: "number", min: 0, value: ov.limits?.[k] ?? "", placeholder: t("con.fromPlan") })]));
  const feat = Object.fromEntries(FEATURES.map((f) => [f, select(f, [["", t("con.fromPlan")], ["1", t("ui.yes")], ["0", t("ui.no")]], ov.features?.[f] === undefined ? "" : ov.features[f] ? "1" : "0")]));
  const price = Object.fromEntries(CURRENCIES.map((c) => [c, { m: h("input", { type: "number", step: "0.01", min: 0, value: ov.prices?.[c]?.m != null ? ov.prices[c].m / 100 : "", placeholder: "—" }), y: h("input", { type: "number", step: "0.01", min: 0, value: ov.prices?.[c]?.y != null ? ov.prices[c].y / 100 : "", placeholder: "—" }) }]));
  const discount = h("input", { type: "number", min: 0, max: 100, value: ov.discount ?? "" });
  const trialDays = h("input", { type: "number", min: 0, max: 365, value: ov.trialDays ?? "" });
  const note = h("input", { value: ov.note ?? "" });
  return formDialog(title, h("div", { class: "stack" },
    h("p", { class: "small muted" }, t("con.overridesHint")),
    h("h3", {}, t("con.limits")), h("div", { class: "form-grid" }, LIMITS.map((k) => field(t(`lim.${k}`), lim[k]))),
    h("h3", {}, t("con.features")), h("div", { class: "form-grid" }, FEATURES.map((f) => field(t(`feature.${f}`), feat[f]))),
    h("h3", {}, t("con.prices")), h("div", { class: "form-grid" }, CURRENCIES.flatMap((c) => [field(`${c} / ${t("pl.per1.m")}`, price[c].m), field(`${c} / ${t("pl.per1.y")}`, price[c].y)])),
    h("div", { class: "form-grid" }, field(t("con.discount"), discount, { hint: "%" }), field(t("con.trialDays"), trialDays), field(t("con.note"), note, { wide: true }))),
  () => ({
    limits: Object.fromEntries(LIMITS.filter((k) => lim[k].value !== "").map((k) => [k, Number(lim[k].value)])),
    features: Object.fromEntries(FEATURES.filter((f) => feat[f].value !== "").map((f) => [f, feat[f].value === "1"])),
    prices: Object.fromEntries(CURRENCIES.map((c) => [c, Object.fromEntries(["m", "y"].filter((p) => price[c][p].value !== "").map((p) => [p, Math.round(Number(price[c][p].value) * 100)]))]).filter(([, v]) => Object.keys(v).length)),
    discount: discount.value === "" ? undefined : Number(discount.value), trialDays: trialDays.value === "" ? undefined : Number(trialDays.value), note: note.value || undefined,
  }), { wide: true });
}

// ---------- accounts ----------
export async function accounts(route) {
  const q = route.query.get("q") ?? "";
  const { items } = await api("GET", `console/accounts?q=${encodeURIComponent(q)}`);
  const search = h("input", { type: "search", value: q, placeholder: t("con.searchAccounts"), onkeydown: (e) => { if (e.key === "Enter") go(`#/console/accounts?q=${encodeURIComponent(search.value)}`); } });
  return h("div", { class: "page" }, head(t("con.n.accounts"), t("con.accountsSub", { n: items.length })),
    h("div", { class: "row filters" }, search),
    h("div", { class: "card flush" }, items.length ? h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("con.client")), h("th", {}, t("acc.kind")), h("th", {}, t("con.region")), h("th", { class: "num" }, t("pl.n.orgs")), h("th", {}, t("con.created")), h("th", {}, t("con.lastSeen")))),
      h("tbody", {}, items.map((a) => h("tr", { class: "click", onclick: () => go(`#/console/accounts/${a.id}`) },
        h("td", {}, h("div", { class: "row" }, avatar(a.name), h("div", {}, h("a", { href: `#/console/accounts/${a.id}` }, h("b", {}, a.name)), h("div", { class: "tiny faint" }, `${a.login} · ${a.email ?? ""}`)))),
        h("td", {}, a.kind === "company" ? a.legalName || t("acc.company") : t("acc.person")), h("td", {}, a.region ?? "—"), h("td", { class: "num" }, a.orgs),
        h("td", { class: "small" }, fmtDate(a.createdAt)), h("td", { class: "small" }, a.lastSeen ? fmtDate(a.lastSeen, true) : "—")))))) : empty("users", t("con.noAccounts"))));
}
export async function account(route) {
  const a = await api("GET", `console/accounts/${route.params[0]}`);
  const reload = () => go(`#/console/accounts/${a.id}?keep=1`);
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("div", { class: "crumbs" }, h("a", { href: "#/console/accounts" }, t("con.n.accounts")), " › "), h("h1", {}, a.name), h("p", { class: "sub" }, `${a.login} · ${a.email ?? ""}${a.verified ? " ✓" : ""}`)),
      h("div", { class: "row" }, a.disabled ? h("span", { class: "badge bad" }, t("con.disabled")) : null,
        can("accounts") ? h("button", { class: "btn", onclick: async () => { if (await act(() => api("PATCH", `console/accounts/${a.id}`, { disabled: !a.disabled }), t("ui.saved"))) reload(); } }, a.disabled ? t("con.enable") : t("con.disable")) : null)),
    h("div", { class: "cols cols-2-1" },
      h("div", { class: "stack" },
        h("div", { class: "card stack" }, h("h2", {}, t("pl.n.orgs")), a.orgs.length ? orgTable(a.orgs) : h("p", { class: "small muted" }, t("con.noOrgs"))),
        h("div", { class: "card stack" }, h("h2", {}, t("pl.invoices")), a.invoices.length ? invoiceTable(a.invoices, "#/console/invoices/") : h("p", { class: "small muted" }, t("pl.noInvoices")))),
      h("div", { class: "stack" },
        h("div", { class: "card stack" }, h("h2", {}, t("acc.profile")), h("div", { class: "facts" },
          [["acc.kind", a.kind === "company" ? t("acc.company") : t("acc.person")], ["acc.legalName", a.legalName], ["acc.taxId", a.taxId], ["acc.vatId", a.vatId], ["pl.country", a.country], ["con.region", a.region], ["acc.address", a.address], ["con.created", fmtDate(a.createdAt)]]
            .map(([k, v]) => h("div", { class: "fact" }, h("div", { class: "k" }, t(k)), h("div", { class: "v" }, v || "—"))))),
        h("div", { class: "card stack" }, h("div", { class: "row", style: "justify-content:space-between" }, h("h2", {}, t("con.accountOverrides")), can("billing") ? h("button", { class: "btn sm", onclick: () => overridesDialog(a.overrides, t("con.accountOverrides")).then(async (v) => { if (v && await act(() => api("PATCH", `console/accounts/${a.id}`, { overrides: v }), t("ui.saved"))) reload(); }) }, icon("edit"), t("ui.edit")) : null),
          h("p", { class: "tiny faint" }, t("con.accountOverridesHint")), overridesView(a.overrides)),
        h("div", { class: "card stack" }, h("h2", {}, t("pay.methods")), a.methods.length ? h("div", { class: "stack tight" }, a.methods.map((m) => h("div", { class: "small" }, `${t(`prov.${m.provider}`)} · ${m.label}`))) : h("p", { class: "small muted" }, t("pay.noMethods"))),
        h("div", { class: "card stack" }, h("h2", {}, t("con.note")), (() => {
          const note = h("textarea", { rows: 3 }, a.note ?? "");
          return h("div", { class: "stack tight" }, note, h("button", { class: "btn sm", style: "align-self:flex-end", onclick: () => act(() => api("PATCH", `console/accounts/${a.id}`, { note: note.value }), t("ui.saved")) }, t("ui.save")));
        })()))));
}

// ---------- invoices and payments ----------
export async function invoices(route) {
  const st = route.query.get("status") ?? "";
  const { items } = await api("GET", `console/billing/invoices${st ? `?status=${st}` : ""}`);
  const status = select("status", [["", t("con.anyStatus")], ...["open", "paid", "void", "refunded"].map((x) => [x, t(`ist.${x}`)])], st, { onchange: (e) => go(`#/console/invoices${e.target.value ? `?status=${e.target.value}` : ""}`) });
  return h("div", { class: "page" }, head(t("con.n.invoices"), t("con.invoicesSub"), h("a", { class: "btn", href: "#/console/payments" }, t("con.payments"))),
    h("div", { class: "row filters" }, status),
    h("div", { class: "card flush" }, items.length ? invoiceTable(items, "#/console/invoices/") : empty("receipt", t("pl.noInvoices"))));
}
export async function invoice(route) {
  const inv = await api("GET", `console/billing/invoices/${route.params[0]}`);
  const post = (action, body = {}) => act(() => api("POST", `console/billing/invoices/${inv.id}/${action}`, body), t("ui.saved")).then((r) => r && go(`#/console/invoices/${inv.id}?keep=1`));
  const actions = can("billing") ? h("span", { class: "row" },
    inv.status === "open" ? h("button", { class: "btn primary", onclick: async () => {
      const ref = h("input", { placeholder: t("con.transferRef") });
      const ok = await formDialog(t("con.markPaid"), h("div", { class: "stack" }, h("p", { class: "small muted" }, t("con.markPaidHint", { amount: money(inv.total, inv.currency) })), field(t("con.transferRef"), ref)), () => ({ ref: ref.value }));
      if (ok) post("paid", ok);
    } }, icon("check"), t("con.markPaid")) : null,
    inv.status === "open" ? h("button", { class: "btn", onclick: () => post("send") }, icon("mail"), t("con.send")) : null,
    inv.status === "open" ? h("button", { class: "btn ghost", onclick: async () => { if (await confirmDialog(t("con.voidConfirm"), { danger: true })) post("void"); } }, t("con.void")) : null,
    inv.status === "paid" ? h("button", { class: "btn ghost danger", onclick: async () => { if (await confirmDialog(t("con.refundConfirm", { amount: money(inv.total, inv.currency) }), { danger: true })) post("refund"); } }, t("con.refund")) : null) : null;
  return invoiceView(inv, { actions, back: "#/console/invoices" });
}
export async function payments() {
  const { items } = await api("GET", "console/billing/payments");
  return h("div", { class: "page" }, head(t("con.payments"), t("con.paymentsSub"), h("a", { class: "btn", href: "#/console/invoices" }, t("con.n.invoices"))),
    h("div", { class: "card flush" }, items.length ? h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("con.when")), h("th", {}, t("inv.no")), h("th", {}, t("con.provider")), h("th", {}, t("con.ref")), h("th", { class: "num" }, t("inv.amount")), h("th", {}, t("inv.status")))),
      h("tbody", {}, items.map((p) => h("tr", {}, h("td", { class: "small" }, fmtDate(p.at, true)), h("td", { class: "mono" }, h("a", { href: `#/console/invoices/${p.invoice_id}` }, p.no)), h("td", {}, t(`prov.${p.provider}`)), h("td", { class: "mono tiny" }, p.ref ?? "—"), h("td", { class: "num" }, money(p.amount, p.currency)), h("td", {}, statusBadge(p.status, "ist"))))))) : empty("receipt", t("con.noPayments"))));
}

// ---------- plans ----------
export async function plans() {
  const { items } = await api("GET", "console/plans");
  return h("div", { class: "page" }, head(t("con.n.plans"), t("con.plansSub"), can("plans") ? h("button", { class: "btn primary", onclick: () => planDialog().then((r) => r && go("#/console/plans?keep=1")) }, icon("plus"), t("con.newPlan")) : null),
    h("div", { class: "plans" }, items.map((p) => h("div", { class: `card price-plan${p.popular ? " featured" : ""}${p.archived ? " archived" : ""}` },
      h("div", { class: "row", style: "justify-content:space-between" }, h("h3", {}, L(p.name)), h("span", { class: "mono tiny faint" }, p.id)),
      h("div", { class: "chips" }, p.public ? h("span", { class: "chip" }, t("con.public")) : h("span", { class: "chip off" }, t("con.private")), p.popular ? h("span", { class: "chip" }, t("pl.popular")) : null, p.archived ? h("span", { class: "chip off" }, t("con.archived")) : null, h("span", { class: "chip" }, t("pl.trialDays", { n: p.trialDays }))),
      h("div", { class: "stack tight small" }, CURRENCIES.map((c) => h("div", { class: "row", style: "justify-content:space-between" }, h("span", { class: "muted" }, c), h("span", {}, `${money(p.prices[c]?.m, c)} / ${money(p.prices[c]?.y, c)}`)))),
      h("ul", {}, LIMITS.map((k) => h("li", {}, h("span", { class: "muted" }, t(`lim.${k}`)), " ", h("b", {}, limitText(k, p.limits[k]))))),
      h("div", { class: "chips" }, FEATURES.map((f) => h("span", { class: `chip${p.features[f] ? "" : " off"}` }, t(`feature.${f}`)))),
      can("plans") ? h("button", { class: "btn block", onclick: () => planDialog(p).then((r) => r && go("#/console/plans?keep=1")) }, icon("edit"), t("ui.edit")) : null))));
}
function planDialog(p = null) {
  const id = h("input", { value: p?.id ?? "", required: true, disabled: !!p, pattern: "[a-z0-9][a-z0-9-]{1,30}" });
  const name = l10nInput(p?.name ?? {}, { required: true });
  const text = l10nInput(p?.text ?? {});
  const price = Object.fromEntries(CURRENCIES.map((c) => [c, { m: h("input", { type: "number", step: "0.01", min: 0, value: p?.prices?.[c]?.m != null ? p.prices[c].m / 100 : "" }), y: h("input", { type: "number", step: "0.01", min: 0, value: p?.prices?.[c]?.y != null ? p.prices[c].y / 100 : "" }) }]));
  const lim = Object.fromEntries(LIMITS.map((k) => [k, h("input", { type: "number", min: 0, value: p?.limits?.[k] ?? "", placeholder: t("lim.none") })]));
  const feat = Object.fromEntries(FEATURES.map((f) => [f, h("input", { type: "checkbox", checked: p ? !!p.features?.[f] : true })]));
  const trialDays = h("input", { type: "number", min: 0, max: 90, value: p?.trialDays ?? 14 });
  const sort = h("input", { type: "number", value: p?.sort ?? 9 });
  const pub = h("input", { type: "checkbox", checked: p ? p.public : true });
  const popular = h("input", { type: "checkbox", checked: !!p?.popular });
  const archived = h("input", { type: "checkbox", checked: !!p?.archived });
  const chk = (el, label) => h("label", { class: "check" }, el, h("span", {}, label));
  return formDialog(p ? t("con.editPlan") : t("con.newPlan"), h("div", { class: "stack" },
    h("div", { class: "form-grid" }, field("ID", id, { req: true }), field(t("con.trialDays"), trialDays), field(t("con.sort"), sort)),
    field(t("con.planName"), name.el, { req: true }), field(t("con.planText"), text.el),
    h("h3", {}, t("con.prices")), h("div", { class: "form-grid" }, CURRENCIES.flatMap((c) => [field(`${c} / ${t("pl.per1.m")}`, price[c].m), field(`${c} / ${t("pl.per1.y")}`, price[c].y)])),
    h("h3", {}, t("con.limits")), h("div", { class: "form-grid" }, LIMITS.map((k) => field(t(`lim.${k}`), lim[k]))),
    h("h3", {}, t("con.features")), h("div", { class: "row wrap" }, FEATURES.map((f) => chk(feat[f], t(`feature.${f}`)))),
    h("div", { class: "row wrap" }, chk(pub, t("con.public")), chk(popular, t("pl.popular")), chk(archived, t("con.archived")))),
  () => {
    const b = {
      id: id.value, name: name.value(), text: text.value(), trialDays: trialDays.value, sort: sort.value, public: pub.checked, popular: popular.checked, archived: archived.checked,
      prices: Object.fromEntries(CURRENCIES.map((c) => [c, { m: price[c].m.value === "" ? null : Math.round(Number(price[c].m.value) * 100), y: price[c].y.value === "" ? null : Math.round(Number(price[c].y.value) * 100) }])),
      limits: Object.fromEntries(LIMITS.map((k) => [k, lim[k].value === "" ? null : Number(lim[k].value)])),
      features: Object.fromEntries(FEATURES.map((f) => [f, feat[f].checked])),
    };
    return p ? api("PUT", `console/plans/${p.id}`, b) : api("POST", "console/plans", b);
  }, { wide: true });
}

// ---------- content and documents ----------
export async function content() {
  const c = await api("GET", "console/content");
  const title = l10nInput(c.landing?.title ?? {}, { placeholder: t("pl.title") });
  const lead = l10nInput(c.landing?.lead ?? {}, { multiline: true, placeholder: t("pl.lead") });
  const announce = l10nInput(c.landing?.announce ?? {});
  let news = [...(c.whatsnew ?? [])];
  const list = h("div", { class: "stack" });
  const drawNews = () => list.replaceChildren(...news.map((n, i) => h("div", { class: "list-item" }, h("span", { class: "ic" }, icon("star")), h("span", { class: "grow" }, h("div", { class: "t1" }, L(n.title)), h("div", { class: "t2" }, `${n.date} · ${L(n.text).slice(0, 120)}`)),
    can("content") ? h("button", { class: "icon-btn", onclick: () => { news.splice(i, 1); drawNews(); } }, icon("trash")) : null)));
  drawNews();
  return h("div", { class: "page" }, head(t("con.n.content"), t("con.contentSub")),
    h("div", { class: "card stack" }, h("h2", {}, t("con.landing")), h("p", { class: "small muted" }, t("con.landingHint")),
      field(t("con.heroTitle"), title.el), field(t("con.heroLead"), lead.el), field(t("con.announce"), announce.el, { hint: t("con.announceHint") }),
      can("content") ? h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", onclick: () => act(() => api("PUT", "console/content", { landing: { title: title.value(), lead: lead.value(), announce: announce.value() } }), t("ui.saved")) }, t("ui.save"))) : null),
    h("div", { class: "card stack" }, h("div", { class: "row", style: "justify-content:space-between" }, h("h2", {}, t("news.title")),
      can("content") ? h("button", { class: "btn sm", onclick: async () => {
        const date = h("input", { type: "date", value: new Date().toISOString().slice(0, 10), required: true });
        const nt = l10nInput({}, { required: true });
        const nx = l10nInput({}, { multiline: true });
        const r = await formDialog(t("con.addNews"), h("div", { class: "stack" }, field(t("con.date"), date), field(t("con.newsTitle"), nt.el, { req: true }), field(t("con.newsText"), nx.el)), () => ({ date: date.value, title: nt.value(), text: nx.value() }));
        if (r) { news = [r, ...news]; drawNews(); }
      } }, icon("plus"), t("con.addNews")) : null),
    list, can("content") ? h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", onclick: () => act(() => api("PUT", "console/content", { whatsnew: news }), t("ui.saved")) }, t("ui.save"))) : null));
}
export async function legal() {
  const { items, current } = await api("GET", "console/legal");
  return h("div", { class: "page" }, head(t("con.n.legal"), t("con.legalSub"), can("legal") ? h("button", { class: "btn primary", onclick: () => publishDoc() }, icon("plus"), t("con.newVersion")) : null),
    h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("con.doc")), h("th", {}, t("con.scope")), h("th", { class: "num" }, t("con.version")), h("th", {}, t("con.published")), h("th", {}, ""))),
      h("tbody", {}, items.map((d) => h("tr", {}, h("td", {}, h("a", { href: `#/legal/${d.id}` }, d.title)), h("td", {}, t(`scope.${d.scope}`)), h("td", { class: "num" }, `v${d.version}`), h("td", { class: "small" }, `${fmtDate(d.published_at)} · ${d.by ?? ""}`),
        h("td", {}, current.includes(d.id) ? h("span", { class: "badge good" }, t("con.inForce")) : h("span", { class: "badge mute" }, t("con.older"))))))))),
    h("p", { class: "small muted" }, t("con.legalHint")));
}
async function publishDoc() {
  const kind = select("kind", [["terms", t("legal.terms")], ["privacy", t("legal.privacy")], ["dpa", t("legal.dpa")]], "terms");
  const scope = select("scope", ["base", "eu", "us"].map((s) => [s, t(`scope.${s}`)]), "base");
  const title = h("input", { required: true });
  const body = h("textarea", { rows: 18, required: true, class: "mono" });
  const load = async () => { const d = await api("GET", `console/legal/raw?kind=${kind.value}&scope=${scope.value}`).catch(() => null); title.value = d?.title ?? ""; body.value = d?.body ?? ""; };
  kind.onchange = load; scope.onchange = load;
  await load();
  const r = await formDialog(t("con.newVersion"), h("div", { class: "stack" }, h("div", { class: "form-grid" }, field(t("con.doc"), kind), field(t("con.scope"), scope)), field(t("con.docTitle"), title, { req: true }), field(t("con.docBody"), body, { req: true, hint: t("con.docBodyHint") })),
    () => api("POST", "console/legal", { kind: kind.value, scope: scope.value, title: title.value, body: body.value }), { wide: true, ok: t("con.publish") });
  if (r) { toast(t("con.published", { v: r.version })); go("#/console/legal?keep=1"); }
}

// ---------- team ----------
export async function team() {
  const { items, roles } = await api("GET", "console/team");
  return h("div", { class: "page" }, head(t("con.n.team"), t("con.teamSub"), can("team") ? h("button", { class: "btn primary", onclick: () => addTeam(roles) }, icon("plus"), t("con.addTeam")) : null),
    h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("auth.name")), h("th", {}, t("con.role")), h("th", {}, "2FA"), h("th", {}, t("con.lastSeen")), h("th", {}, ""))),
      h("tbody", {}, items.map((m) => h("tr", {},
        h("td", {}, h("div", { class: "row" }, avatar(m.name), h("div", {}, h("b", {}, m.name), h("div", { class: "tiny faint" }, `${m.login} · ${m.email ?? ""}`)))),
        h("td", {}, can("team") && m.id !== S.me.user.id ? select("role", roles.map((r) => [r, t(`role.${r}`)]), m.role, { onchange: (e) => act(() => api("PATCH", `console/team/${m.id}`, { role: e.target.value }), t("ui.saved")) }) : t(`role.${m.role}`)),
        h("td", {}, m.twofa ? h("span", { class: "badge good" }, m.twofa) : h("span", { class: "badge warn" }, t("ui.no"))),
        h("td", { class: "small" }, m.last_seen ? fmtDate(m.last_seen, true) : "—"),
        h("td", {}, can("team") && m.id !== S.me.user.id ? h("button", { class: "icon-btn", title: t("ui.delete"), onclick: async () => { if (await confirmDialog(t("con.removeTeam", { name: m.name }), { danger: true }) && await act(() => api("DELETE", `console/team/${m.id}`), t("ui.removed"))) go("#/console/team?keep=1"); } }, icon("trash")) : null))))))),
    h("div", { class: "card stack" }, h("h2", {}, t("con.roles")), h("div", { class: "stack tight" }, roles.map((r) => h("div", { class: "small" }, h("b", {}, t(`role.${r}`)), " — ", t(`role.${r}.d`))))));
}
async function addTeam(roles) {
  const name = h("input", { required: true });
  const login = h("input", { required: true, pattern: "[a-z0-9][a-z0-9._\\-]{1,39}" });
  const email = h("input", { type: "email" });
  const role = select("role", roles.map((r) => [r, t(`role.${r}`)]), "support");
  const r = await formDialog(t("con.addTeam"), h("div", { class: "stack" }, field(t("auth.name"), name, { req: true }), h("div", { class: "form-grid" }, field(t("auth.newLogin"), login, { req: true }), field(t("auth.email"), email)), field(t("con.role"), role)),
    () => api("POST", "console/team", { name: name.value, login: login.value.trim().toLowerCase(), email: email.value, role: role.value }));
  if (!r) return;
  if (r.inviteUrl) {
    const { showLink } = await import("./users.js");
    await showLink(t("con.inviteLink"), t("con.inviteText"), r.inviteUrl);
  }
  go("#/console/team?keep=1");
}

// ---------- settings ----------
export async function settings() {
  const s = await api("GET", "console/settings");
  const juris = select("jurisdiction", s.installs.map((j) => [j, t(`install.${j}`)]), s.jurisdiction);
  const prefix = h("input", { value: s.invoicePrefix, maxlength: 6 });
  const days = Object.fromEntries(["graceDays", "readonlyDays", "suspendDays", "slugHoldDays"].map((k) => [k, h("input", { type: "number", min: 0, max: 365, value: s[k] })]));
  const seller = Object.fromEntries(["name", "legalName", "taxId", "vatId", "address", "email"].map((k) => [k, h("input", { value: s.seller[k] ?? "" })]));
  const vat = h("input", { type: "checkbox", checked: !!s.seller.vat });
  const payouts = Object.fromEntries(Object.entries(s.payouts).map(([c, p]) => [c, Object.fromEntries(["bank", "holder", "iban", "swift"].map((k) => [k, h("input", { value: p[k] ?? "" })]))]));
  const prov = Object.fromEntries(Object.entries(s.billing).map(([p, c]) => [p, Object.fromEntries(Object.entries(c).map(([k, v]) => [k, k === "on" ? h("input", { type: "checkbox", checked: !!v }) : k === "env" ? select(k, [["sandbox", "sandbox"], ["live", "live"]], v) : h(k === "publicKey" ? "textarea" : "input", { value: v ?? "", rows: k === "publicKey" ? 3 : null, type: /secret|apiKey|secretKey/i.test(k) ? "password" : "text", autocomplete: "off", spellcheck: "false" }, k === "publicKey" ? v ?? "" : null)]))]));
  const save = (b) => act(() => api("PUT", "console/settings", b), t("ui.saved"));
  const ro = !can("settings");
  const saveBtn = (fn) => ro ? null : h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", onclick: fn }, t("ui.save")));
  return h("div", { class: "page" }, head(t("con.n.settings"), t("con.settingsSub")),
    h("div", { class: "card stack" }, h("h2", {}, t("con.install")), h("p", { class: "small muted" }, t("con.installHint")),
      h("div", { class: "form-grid" }, field(t("con.jurisdiction"), juris, { hint: t("con.jurisdictionHint") }), field(t("con.invoicePrefix"), prefix)),
      h("div", { class: "form-grid" }, Object.entries(days).map(([k, el]) => field(t(`con.${k}`), el))),
      saveBtn(() => save({ jurisdiction: juris.value, invoicePrefix: prefix.value, ...Object.fromEntries(Object.entries(days).map(([k, el]) => [k, Number(el.value)])) }))),
    h("div", { class: "card stack" }, h("h2", {}, t("con.seller")),
      h("div", { class: "form-grid" }, Object.entries(seller).map(([k, el]) => field(t(`seller.${k}`), el))),
      h("label", { class: "check" }, vat, h("span", {}, t("seller.vat"), h("small", {}, t("seller.vatHint")))),
      saveBtn(() => save({ seller: { ...Object.fromEntries(Object.entries(seller).map(([k, el]) => [k, el.value])), vat: vat.checked } }))),
    h("div", { class: "card stack" }, h("h2", {}, t("con.payouts")), h("p", { class: "small muted" }, t("con.payoutsHint")),
      Object.entries(payouts).map(([c, f]) => h("div", { class: "stack tight" }, h("b", {}, c), h("div", { class: "form-grid" }, Object.entries(f).map(([k, el]) => field(t(`payout.${k}`), el))))),
      saveBtn(() => save({ payouts: Object.fromEntries(Object.entries(payouts).map(([c, f]) => [c, Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]))])) }))),
    h("div", { class: "card stack" }, h("h2", {}, t("con.providers")), h("p", { class: "small muted" }, t("con.providersHint", { url: `${location.origin}/api/pay/<provider>/webhook` })),
      Object.entries(prov).map(([p, f]) => h("div", { class: "stack tight provider-box" }, h("div", { class: "row" }, h("label", { class: "check" }, f.on, h("span", {}, h("b", {}, t(`prov.${p}`)), h("small", {}, t(`prov.${p}.d`))))),
        h("div", { class: "form-grid" }, Object.entries(f).filter(([k]) => k !== "on").map(([k, el]) => field(k, el, { wide: k === "publicKey" || k === "base" })),
          p !== "transfer" ? field(t("con.webhookUrl"), h("input", { readonly: true, value: `${location.origin}/api/pay/${p}/webhook`, onclick: (e) => e.target.select() }), { wide: true }) : null))),
      saveBtn(() => save({ billing: Object.fromEntries(Object.entries(prov).map(([p, f]) => [p, Object.fromEntries(Object.entries(f).map(([k, el]) => [k, k === "on" ? el.checked : el.value]))])) }))));
}

// ---------- cells and the log ----------
export async function cells() {
  const { items } = await api("GET", "console/cells");
  return h("div", { class: "page" }, head(t("con.n.cells"), t("con.cellsSub"), can("cells") ? h("button", { class: "btn primary", onclick: () => addCell() }, icon("plus"), t("con.addCell")) : null),
    h("div", { class: "tiles" }, items.map((c) => h("div", { class: "card stack tight" },
      h("div", { class: "row", style: "justify-content:space-between" }, h("b", { class: "mono" }, c.id), h("span", { class: `badge ${c.info?.error ? "bad" : "good"}` }, c.local ? t("con.local") : t("con.remote"))),
      h("div", { class: "small muted" }, `${t(`region.${c.region}`) ?? c.region} · ${c.url}`),
      c.info?.error ? h("div", { class: "note bad small" }, c.info.error) : h("div", { class: "small" }, t("con.cellInfo", { orgs: c.info?.orgs ?? 0, open: c.info?.open ?? 0 }))))),
    h("p", { class: "small muted" }, t("con.cellsHint")));
}
async function addCell() {
  const id = h("input", { required: true, placeholder: "us1" });
  const region = select("region", [["US", t("region.US")], ["EU", t("region.EU")], ["GE", t("region.GE")]], "US");
  const url = h("input", { required: true, placeholder: "https://us1.iams.kimigae.tech" });
  const secret = h("input", { required: true, type: "password", autocomplete: "off" });
  const r = await formDialog(t("con.addCell"), h("div", { class: "stack" }, h("p", { class: "small muted" }, t("con.addCellHint")), h("div", { class: "form-grid" }, field("ID", id, { req: true }), field(t("con.region"), region)), field("URL", url, { req: true }), field(t("con.cellSecret"), secret, { req: true })),
    () => api("POST", "console/cells", { id: id.value, region: region.value, url: url.value, secret: secret.value }));
  if (r) go("#/console/cells?keep=1");
}
export async function log() {
  const { items } = await api("GET", "console/log");
  return h("div", { class: "page" }, head(t("con.n.log"), t("con.logSub")),
    h("div", { class: "card stack" }, items.length ? items.map(logRow) : h("p", { class: "small muted" }, t("con.noLog"))));
}

export { toast, errText };
