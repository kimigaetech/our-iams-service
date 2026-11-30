// The client's own pages: organizations (create, open, plan, payment, short name), the billing profile, saved
// payment methods and invoices. Paying opens the provider's page, or shows the bank details for a transfer.
import { h, icon, field, select, fmtDate, toast, errText, formDialog, confirmDialog, empty, dialog } from "../ui.js";
import { t, L, lang } from "../i18n.js";
import { api } from "../api.js";
import { S, go, act } from "../state.js";
import { money, statusBadge, usageBar, planCard, COUNTRIES, regionOfCountry } from "../platform.js";

const PROVIDER_IC = { paddle: "receipt", bog: "store", paypal: "globe", stripe: "receipt", transfer: "list" };

// ---------- organizations ----------
export async function home(route) {
  const { items } = await api("GET", "orgs");
  const page = h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("pl.n.orgs")), h("p", { class: "sub" }, t("pl.orgsSub"))),
      h("button", { class: "btn primary", onclick: () => newOrg() }, icon("plus"), t("pl.newOrg"))),
    route.query.get("paid") === "1" ? h("div", { class: "note good" }, icon("check", "sm"), t("pay.thanks")) : null,
    items.length ? h("div", { class: "org-grid" }, items.map(orgCard))
      : empty("store", t("pl.noOrgs"), t("pl.noOrgsText"), h("button", { class: "btn primary", onclick: () => newOrg() }, icon("plus"), t("pl.newOrg"))));
  if (route.query.get("new") === "1") queueMicrotask(() => newOrg());
  return page;
}

function orgCard(o) {
  const until = o.status === "trial" ? t("pl.trialUntil", { date: fmtDate(o.trialUntil) }) : o.periodEnd ? t(o.cancelAtEnd ? "pl.endsOn" : "pl.renewsOn", { date: fmtDate(o.periodEnd) }) : "";
  const rows = o.rows.filter((r) => ["units", "sites", "members"].includes(r.key));
  return h("div", { class: "card org-card stack" },
    h("div", { class: "row", style: "justify-content:space-between;align-items:flex-start" },
      h("div", {}, h("h3", {}, o.name), h("div", { class: "small muted mono" }, `#${o.n}${o.slug ? ` · /o/${o.slug}` : ""}`)), statusBadge(o.status)),
    h("div", { class: "row small muted" }, h("span", {}, L(o.planName)), h("span", {}, "·"), h("span", {}, money(o.price, o.currency), " / ", t(`pl.per1.${o.period}`)), until ? h("span", {}, "·") : null, until ? h("span", {}, until) : null),
    h("div", { class: "stack tight" }, rows.map(usageBar)),
    h("div", { class: "row" },
      h("a", { class: "btn primary", href: `/api/orgs/${o.id}/open` }, icon("logout"), t("pl.open")),
      h("a", { class: "btn", href: `#/orgs/${o.id}` }, icon("settings"), t("pl.manage")),
      ["trial", "past_due", "readonly", "suspended"].includes(o.status) ? h("a", { class: "btn ghost", href: `#/orgs/${o.id}?pay=1` }, icon("receipt"), t("pl.payNow")) : null));
}

async function newOrg() {
  const plans = S.cfg?.plans ?? [];
  const name = h("input", { required: true, placeholder: t("ph.company"), autocomplete: "organization" });
  const plan = select("plan", plans.map((p) => [p.id, L(p.name)]), plans.find((p) => p.popular)?.id ?? plans[0]?.id);
  const period = select("period", [["m", t("pl.per.m")], ["y", t("pl.per.y")]], "m");
  const preset = select("preset", [["retail", t("pl.preset.retail")], ["empty", t("pl.preset.empty")]], "retail");
  const sample = h("input", { type: "checkbox", checked: true });
  const r = await formDialog(t("pl.newOrg"), h("div", { class: "stack" },
    h("p", { class: "small muted" }, t("pl.newOrgText", { days: plans[0]?.trialDays ?? 14 })),
    field(t("pl.orgName"), name, { req: true }),
    h("div", { class: "form-grid" }, field(t("pl.plan"), plan), field(t("pl.period"), period)),
    field(t("pl.structure"), preset, { hint: t("pl.structureHint") }),
    h("label", { class: "check" }, sample, h("span", {}, t("auth.sample"), h("small", {}, t("auth.sampleHint"))))),
  () => api("POST", "orgs", { name: name.value, plan: plan.value, period: period.value, preset: preset.value, sample: sample.checked }), { ok: t("pl.create") });
  if (r) { toast(t("pl.created", { n: r.n })); go("#/"); }
}

export async function org(route) {
  const o = await api("GET", `orgs/${route.params[0]}`);
  const acc = await api("GET", "account");
  const page = h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("div", {}, h("div", { class: "crumbs" }, h("a", { href: "#/" }, t("pl.n.orgs")), " › "), h("h1", {}, o.name), h("p", { class: "sub mono" }, `#${o.n} · ${o.url}`)),
      h("div", { class: "row" }, statusBadge(o.status), h("a", { class: "btn primary", href: `/api/orgs/${o.id}/open` }, icon("logout"), t("pl.open")))),
    route.query.get("paid") === "1" ? h("div", { class: "note good" }, icon("check", "sm"), t("pay.thanks")) : null,
    route.query.get("paid") === "0" ? h("div", { class: "note warn" }, t("pay.pending")) : null,
    h("div", { class: "cols cols-2-1" },
      h("div", { class: "stack" }, subscriptionCard(o, acc), invoicesCard(o.invoices)),
      h("div", { class: "stack" }, usageCard(o), slugCard(o), paymentCard(o, acc))));
  if (route.query.get("pay") === "1") queueMicrotask(() => payDialog(o, acc));
  return page;
}

function subscriptionCard(o, acc) {
  let plan = o.plan, period = o.period;
  const box = h("div", { class: "stack" });
  const draw = () => {
    const changed = plan !== o.plan || period !== o.period;
    box.replaceChildren(
      h("div", { class: "facts" },
        h("div", { class: "fact" }, h("div", { class: "k" }, t("pl.status")), h("div", { class: "v" }, statusBadge(o.status))),
        h("div", { class: "fact" }, h("div", { class: "k" }, t("pl.plan")), h("div", { class: "v" }, L(o.planName))),
        h("div", { class: "fact" }, h("div", { class: "k" }, t("pl.price")), h("div", { class: "v" }, money(o.price, o.currency), " / ", t(`pl.per1.${o.period}`))),
        h("div", { class: "fact" }, h("div", { class: "k" }, o.status === "trial" ? t("pl.trialEnds") : t("pl.paidUntil")), h("div", { class: "v" }, fmtDate(o.status === "trial" ? o.trialUntil : o.periodEnd)))),
      h("div", { class: "seg" }, ["m", "y"].map((p) => h("button", { type: "button", class: p === period ? "on" : "", onclick: () => { period = p; draw(); } }, t(`pl.per.${p}`)))),
      h("div", { class: "plans small-plans" }, o.plans.map((p) => planCard(p, o.currency, period, {
        compact: true,
        action: p.id === plan ? h("span", { class: "btn block on-plan" }, icon("check", "sm"), t("pl.chosen")) : h("button", { class: "btn block", type: "button", onclick: () => { plan = p.id; draw(); } }, t("pl.choose")),
      }))),
      h("div", { class: "row", style: "justify-content:flex-end" },
        changed ? h("button", { class: "btn primary", onclick: async () => { if (await act(() => api("PATCH", `orgs/${o.id}`, { plan, period }), t("ui.saved"))) go(`#/orgs/${o.id}?keep=1`); } }, t("pl.applyPlan")) : null,
        h("button", { class: `btn ${changed ? "" : "primary"}`, onclick: () => payDialog(o, acc) }, icon("receipt"), o.status === "active" ? t("pl.payAhead") : t("pl.payNow")),
        o.status === "active" ? h("button", { class: "btn ghost", onclick: async () => {
          if (!o.cancelAtEnd && !(await confirmDialog(t("pl.cancelConfirm", { date: fmtDate(o.periodEnd) }), { danger: true }))) return;
          if (await act(() => api("PATCH", `orgs/${o.id}`, { cancelAtEnd: !o.cancelAtEnd }), t("ui.saved"))) go(`#/orgs/${o.id}?keep=1`);
        } }, o.cancelAtEnd ? t("pl.resume") : t("pl.cancel")) : null),
      o.cancelAtEnd ? h("p", { class: "small muted" }, t("pl.endsOn", { date: fmtDate(o.periodEnd) })) : null);
  };
  draw();
  return h("div", { class: "card stack" }, h("h2", {}, t("pl.subscription")), box);
}

function usageCard(o) {
  const feats = Object.entries(o.features ?? {});
  return h("div", { class: "card stack" }, h("h2", {}, t("pl.usage")),
    h("div", { class: "stack tight" }, o.rows.map(usageBar)),
    h("div", { class: "chips" }, feats.map(([f, on]) => h("span", { class: `chip${on ? "" : " off"}` }, on ? icon("check", "sm") : icon("x", "sm"), t(`feature.${f}`)))),
    o.usageAt ? h("p", { class: "tiny faint" }, t("pl.usageAt", { date: fmtDate(o.usageAt, true) })) : null);
}

function slugCard(o) {
  const input = h("input", { value: o.slug ?? "", placeholder: "my-company", pattern: "[a-z][a-z0-9-]{2,30}[a-z0-9]", disabled: o.status !== "active" });
  return h("div", { class: "card stack" }, h("h2", {}, t("pl.slug")),
    h("p", { class: "small muted" }, o.status === "active" ? t("pl.slugHint", { n: o.n }) : t("pl.slugActive")),
    h("div", { class: "row" }, h("span", { class: "muted mono small" }, "/o/"), input,
      h("button", { class: "btn", disabled: o.status !== "active", onclick: async () => { if (await act(() => api("PATCH", `orgs/${o.id}`, { slug: input.value }), t("ui.saved"))) go(`#/orgs/${o.id}?keep=1`); } }, t("ui.save"))));
}

function paymentCard(o, acc) {
  const methods = acc.methods ?? [];
  const sel = select("method", [["", t("pay.useDefault")], ...methods.map((m) => [m.id, `${t(`prov.${m.provider}`)} · ${m.label}`])], o.payMethod ?? "");
  const own = !!o.billing?.kind;
  const kind = select("kind", [["person", t("acc.person")], ["company", t("acc.company")]], o.billing?.kind ?? "company");
  const legal = h("input", { value: o.billing?.legalName ?? "" });
  const taxId = h("input", { value: o.billing?.taxId ?? "" });
  const vatId = h("input", { value: o.billing?.vatId ?? "" });
  const address = h("input", { value: o.billing?.address ?? "" });
  const ownBox = h("input", { type: "checkbox", checked: own });
  const fields = h("div", { class: `form-grid${own ? "" : " hidden"}` }, field(t("acc.kind"), kind), field(t("acc.legalName"), legal), field(t("acc.taxId"), taxId), field(t("acc.vatId"), vatId), field(t("acc.address"), address, { wide: true }));
  ownBox.addEventListener("change", () => fields.classList.toggle("hidden", !ownBox.checked));
  return h("div", { class: "card stack" }, h("h2", {}, t("pay.forOrg")),
    h("p", { class: "small muted" }, t("pay.forOrgHint")),
    field(t("pay.method"), sel, { hint: methods.length ? null : t("pay.noMethods") }),
    h("label", { class: "check" }, ownBox, h("span", {}, t("pay.ownDetails"), h("small", {}, t("pay.ownDetailsHint")))), fields,
    h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn", onclick: async () => {
      const billing = ownBox.checked ? { kind: kind.value, legalName: legal.value, taxId: taxId.value, vatId: vatId.value, address: address.value } : { kind: null };
      if (await act(() => api("PATCH", `orgs/${o.id}`, { payMethod: sel.value || null, billing }), t("ui.saved"))) go(`#/orgs/${o.id}?keep=1`);
    } }, t("ui.save"))));
}

function invoicesCard(list) {
  return h("div", { class: "card stack" }, h("h2", {}, t("pl.invoices")),
    list.length ? invoiceTable(list) : h("p", { class: "small muted" }, t("pl.noInvoices")));
}
export function invoiceTable(list, base = "#/invoices/") {
  return h("div", { class: "table-wrap" }, h("table", { class: "t" },
    h("thead", {}, h("tr", {}, h("th", {}, t("inv.no")), h("th", {}, t("inv.org")), h("th", {}, t("inv.period")), h("th", { class: "num" }, t("inv.total")), h("th", {}, t("inv.status")))),
    h("tbody", {}, list.map((i) => h("tr", { class: "click", onclick: () => go(`${base}${i.id}`) },
      h("td", { class: "mono" }, h("a", { href: `${base}${i.id}` }, i.no)), h("td", {}, i.org ? `${i.org.name} #${i.org.n}` : "—"),
      h("td", { class: "small" }, i.periodStart ? `${fmtDate(i.periodStart)} – ${fmtDate(i.periodEnd)}` : t(`inv.kind.${i.kind}`)),
      h("td", { class: "num" }, money(i.total, i.currency)), h("td", {}, statusBadge(i.status, "ist")))))));
}

/** How to pay: a saved card (charged at once), a provider's page, or a bank transfer. */
async function payDialog(o, acc, invoiceId = null) {
  const providers = o.providers ?? [];
  const methods = (acc.methods ?? []).filter((m) => providers.includes(m.provider));
  if (!providers.length) return toast(t("pay.noProviders"), true);
  const choice = await dialog((close) => h("div", { class: "stack" },
    h("h2", {}, t("pay.how")),
    h("p", { class: "small muted" }, t("pay.howText", { amount: money(o.price, o.currency), period: t(`pl.per1.${o.period}`) })),
    methods.length ? h("div", { class: "stack tight" }, h("div", { class: "eyebrow" }, t("pay.saved")), methods.map((m) => h("button", { type: "button", class: "pay-opt", onclick: () => close({ methodId: m.id }) }, icon("receipt"), h("span", { class: "grow" }, h("b", {}, m.label), h("div", { class: "small muted" }, t(`prov.${m.provider}`))), icon("chevronR", "sm")))) : null,
    h("div", { class: "stack tight" }, h("div", { class: "eyebrow" }, t("pay.new")), providers.map((p) => h("button", { type: "button", class: "pay-opt", onclick: () => close({ provider: p }) },
      icon(PROVIDER_IC[p] ?? "receipt"), h("span", { class: "grow" }, h("b", {}, t(`prov.${p}`)), h("div", { class: "small muted" }, t(`prov.${p}.d`))), icon("chevronR", "sm")))),
    h("div", { class: "dlg-foot" }, h("button", { class: "btn", type: "button", onclick: () => close(null) }, t("ui.cancel")))));
  if (!choice) return;
  try {
    const r = invoiceId ? await api("POST", `invoices/${invoiceId}/pay`, { ...choice, returnTo: `#/orgs/${o.id}` }) : await api("POST", `orgs/${o.id}/pay`, { ...choice, returnTo: `#/orgs/${o.id}` });
    if (r.url) { location.href = r.url; return; }
    if (r.transfer) return go(`#/invoices/${r.invoiceId}?transfer=1`);
    if (r.charged) { toast(r.paid ? t("pay.thanks") : t("pay.pending")); go(`#/orgs/${o.id}?keep=1`); }
  } catch (e) { toast(errText(e), true); }
}

// ---------- billing ----------
export async function billing() {
  const acc = await api("GET", "account");
  const { items } = await api("GET", "invoices");
  const a = acc.account ?? {};
  const kind = select("kind", [["person", t("acc.person")], ["company", t("acc.company")]], a.kind ?? "person");
  const legal = h("input", { value: a.legal_name ?? "" });
  const taxId = h("input", { value: a.tax_id ?? "" });
  const vatId = h("input", { value: a.vat_id ?? "" });
  const country = select("country", COUNTRIES, a.country ?? "");
  const address = h("textarea", { rows: 2 }, a.address ?? "");
  const methods = acc.methods ?? [];
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("pl.n.billing")), h("p", { class: "sub" }, t("pl.billingSub")))),
    h("div", { class: "cols cols-2-1" },
      h("div", { class: "stack" },
        h("div", { class: "card stack" }, h("h2", {}, t("pl.invoices")), items.length ? invoiceTable(items) : h("p", { class: "small muted" }, t("pl.noInvoices")))),
      h("div", { class: "stack" },
        h("div", { class: "card stack" }, h("h2", {}, t("acc.profile")), h("p", { class: "small muted" }, t("acc.profileHint")),
          field(t("acc.kind"), kind), field(t("acc.legalName"), legal),
          h("div", { class: "form-grid" }, field(t("acc.taxId"), taxId), field(t("acc.vatId"), vatId, { hint: t("acc.vatHint") })),
          field(t("pl.country"), country, { hint: t("acc.countryHint", { region: t(`region.${a.region ?? regionOfCountry(a.country) ?? "GE"}`) }) }), field(t("acc.address"), address),
          h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", onclick: async () => {
            if (await act(() => api("PUT", "account", { kind: kind.value, legalName: legal.value, taxId: taxId.value, vatId: vatId.value, country: country.value, address: address.value }), t("ui.saved"))) { S.me = await api("GET", "auth/me"); go("#/billing?keep=1"); }
          } }, t("ui.save")))),
        h("div", { class: "card stack" }, h("h2", {}, t("pay.methods")),
          methods.length ? h("div", { class: "list" }, methods.map((m) => h("div", { class: "list-item" }, h("span", { class: "ic" }, icon("receipt")),
            h("span", { class: "grow" }, h("div", { class: "t1" }, m.label, a.default_method === m.id ? h("span", { class: "badge good", style: "margin-left:6px" }, t("pay.default")) : null), h("div", { class: "t2" }, `${t(`prov.${m.provider}`)}${m.expires ? ` · ${m.expires}` : ""}`)),
            a.default_method === m.id ? null : h("button", { class: "btn sm", onclick: async () => { if (await act(() => api("PUT", `methods/${m.id}`), t("ui.saved"))) go("#/billing?keep=1"); } }, t("pay.makeDefault")),
            h("button", { class: "icon-btn", title: t("ui.delete"), onclick: async () => { if (await confirmDialog(t("pay.removeConfirm"), { danger: true }) && await act(() => api("DELETE", `methods/${m.id}`), t("ui.removed"))) go("#/billing?keep=1"); } }, icon("trash"))))) : h("p", { class: "small muted" }, t("pay.noMethodsLong")),
          h("p", { class: "tiny faint" }, t("pay.methodsHint", { list: (acc.providers ?? []).map((p) => t(`prov.${p}`)).join(", ") || "—" }))))));
}

// ---------- one invoice ----------
export async function invoice(route) {
  if (!route.params[0]) return billing();
  const inv = await api("GET", `invoices/${route.params[0]}`);
  return invoiceView(inv, {
    actions: inv.status === "open" ? h("button", { class: "btn primary", onclick: async () => {
      const o = { id: inv.orgId, providers: inv.providers, price: inv.total, currency: inv.currency, period: inv.period ?? "m" };
      const acc = await api("GET", "account");
      payDialog(o, acc, inv.id);
    } }, icon("receipt"), t("pl.payNow")) : null,
    query: route.query,
  });
}

/** An invoice as a document: printable, with the bank details for a transfer. */
export function invoiceView(inv, { actions, query, back = "#/billing" } = {}) {
  const s = inv.seller ?? {}, b = inv.buyer ?? {};
  const pay = inv.payout;
  return h("div", { class: "page" },
    h("div", { class: "page-head no-print" },
      h("div", {}, h("div", { class: "crumbs" }, h("a", { href: back }, t("pl.invoices")), " › "), h("h1", {}, `${t("inv.title")} ${inv.no}`)),
      h("div", { class: "row" }, statusBadge(inv.status, "ist"), actions, h("button", { class: "btn", onclick: () => print() }, icon("print"), t("ui.print")))),
    query?.get("paid") === "1" ? h("div", { class: "note good no-print" }, icon("check", "sm"), t("pay.thanks")) : null,
    query?.get("paid") === "0" ? h("div", { class: "note warn no-print" }, t("pay.pending")) : null,
    query?.get("cancelled") === "1" ? h("div", { class: "note info no-print" }, t("pay.cancelled")) : null,
    h("div", { class: "card invoice-doc stack" },
      h("div", { class: "row", style: "justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:16px" },
        h("div", { class: "stack tight" }, h("div", { class: "row" }, h("span", { class: "brand-mark" }, "KT"), h("b", {}, s.legalName || s.name)), h("span", { class: "small muted" }, s.address), s.taxId ? h("span", { class: "small muted" }, `${t("acc.taxId")}: ${s.taxId}`) : null, s.vatId ? h("span", { class: "small muted" }, `VAT: ${s.vatId}`) : null, h("span", { class: "small muted" }, s.email)),
        h("div", { class: "stack tight right" }, h("h2", {}, `${t("inv.title")} ${inv.no}`), h("span", { class: "small muted" }, `${t("inv.date")}: ${fmtDate(inv.createdAt)}`), inv.dueAt ? h("span", { class: "small muted" }, `${t("inv.due")}: ${fmtDate(inv.dueAt)}`) : null, inv.paidAt ? h("span", { class: "small good-text" }, `${t("inv.paidAt")}: ${fmtDate(inv.paidAt)}`) : null)),
      h("div", { class: "stack tight" }, h("div", { class: "eyebrow" }, t("inv.billTo")), h("b", {}, b.name), b.address ? h("span", { class: "small muted" }, b.address) : null, b.taxId ? h("span", { class: "small muted" }, `${t("acc.taxId")}: ${b.taxId}`) : null, b.vatId ? h("span", { class: "small muted" }, `VAT: ${b.vatId}`) : null, h("span", { class: "small muted" }, [b.country, b.email].filter(Boolean).join(" · "))),
      h("table", { class: "t keep" },
        h("thead", {}, h("tr", {}, h("th", {}, t("inv.item")), h("th", { class: "num" }, t("inv.qty")), h("th", { class: "num" }, t("inv.amount")))),
        h("tbody", {}, inv.lines.map((l) => h("tr", {}, h("td", {}, l.text), h("td", { class: "num" }, l.qty ?? 1), h("td", { class: "num" }, money(l.amount * (l.qty ?? 1), inv.currency))))),
        h("tfoot", {},
          h("tr", {}, h("td", { colspan: 2 }, t("inv.subtotal")), h("td", { class: "num" }, money(inv.subtotal, inv.currency))),
          h("tr", {}, h("td", { colspan: 2 }, inv.taxRate ? `${t("inv.tax")} ${inv.taxRate}%` : t("inv.tax")), h("td", { class: "num" }, money(inv.tax, inv.currency))),
          h("tr", { class: "strong" }, h("td", { colspan: 2 }, t("inv.total")), h("td", { class: "num" }, money(inv.total, inv.currency))))),
      inv.taxNote ? h("p", { class: "small muted" }, t(inv.taxNote)) : null,
      inv.status === "open" && pay && (pay.iban || pay.bank) ? h("div", { class: "note info stack tight" }, h("b", {}, t("inv.transfer")),
        h("span", { class: "small" }, [pay.holder, pay.bank, pay.iban ? `IBAN ${pay.iban}` : null, pay.swift ? `SWIFT ${pay.swift}` : null].filter(Boolean).join(" · ")),
        h("span", { class: "small" }, t("inv.transferRef", { no: inv.no }))) : null,
      inv.payments?.length ? h("div", { class: "stack tight" }, h("div", { class: "eyebrow" }, t("inv.payments")), inv.payments.map((p) => h("div", { class: "small" }, `${fmtDate(p.at, true)} · ${t(`prov.${p.provider}`)} · ${money(p.amount, p.currency)} · ${t(`ist.${p.status}`)}${p.ref ? ` · ${p.ref}` : ""}`))) : null));
}

export { lang };
