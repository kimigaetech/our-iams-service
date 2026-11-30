// The platform: the public site (landing, pricing, documents), sign-in and sign-up of clients, the client's
// organizations and billing, and the console of the team. Organizations themselves open under /o/<n>/.
import { h, icon, toast, errText, rates, select, field, avatar } from "./ui.js";
import { t, L, lang } from "./i18n.js";
import { api, loadConfig } from "./api.js";
import { S } from "./state.js";
import { lookSwitcher, langPopover } from "./app.js";
import { BRAND } from "/shared/brand.js";
import { LIMITS, FEATURES } from "/shared/plans.js";
import { EU_COUNTRIES } from "/shared/jurisdiction.js";

const app = document.getElementById("app");

// ---------- shared bits ----------
const LOC = { ka: "ka-GE", en: "en-GB", ru: "ru-RU" };
/** Money exactly as billed: minor units in their own currency. */
export function money(minor, cur) {
  if (minor === null || minor === undefined) return "—";
  try {
    return new Intl.NumberFormat(LOC[lang.ui] ?? "en-GB", { style: "currency", currency: cur, currencyDisplay: "narrowSymbol", minimumFractionDigits: minor % 100 ? 2 : 0 })
      .formatToParts(minor / 100).map((p) => (p.type === "currency" && cur === "GEL" ? "₾" : p.value)).join("");
  } catch { return `${(minor / 100).toFixed(2)} ${cur}`; }
}
export const STATUS_TONE = { trial: "info", active: "good", past_due: "warn", readonly: "warn", suspended: "bad", deleted: "mute", open: "warn", paid: "good", void: "mute", refunded: "mute" };
export const statusBadge = (st, prefix = "ost") => h("span", { class: `badge ${STATUS_TONE[st] ?? ""}` }, h("span", { class: "dot" }), t(`${prefix}.${st}`));
export const limitText = (k, v) => (v === null || v === undefined ? t("lim.none") : k === "storageMb" ? (v >= 1024 ? `${Math.round(v / 1024)} GB` : `${v} MB`) : new Intl.NumberFormat(LOC[lang.ui]).format(v));
/** Usage of one limit as a bar. */
export function usageBar(row) {
  const pct = row.limit ? Math.min(100, Math.round((row.used / row.limit) * 100)) : 0;
  return h("div", { class: "use-row" },
    h("div", { class: "row small", style: "justify-content:space-between" }, h("span", {}, t(`lim.${row.key}`)), h("span", { class: "muted num" }, `${limitText(row.key, row.used)} / ${limitText(row.key, row.limit)}`)),
    h("div", { class: `use-bar${row.over ? " over" : row.warn ? " warn" : ""}` }, h("span", { style: `width:${row.limit === null ? 4 : pct}%` })));
}
export const COUNTRIES = [["US", "United States"], ["GE", "Georgia · საქართველო"], ...EU_COUNTRIES.map((c) => [c, new Intl.DisplayNames(["en"], { type: "region" }).of(c)]).sort((a, b) => a[1].localeCompare(b[1]))];
export const regionOfCountry = (c) => (c === "US" ? "US" : c === "GE" ? "GE" : EU_COUNTRIES.includes(c) ? "EU" : null);
const CUR_OF = { US: "USD", EU: "EUR", GE: "GEL" };

// ---------- the public site ----------
function top() {
  const signed = !!S.me;
  return h("header", { class: "landing-top" },
    h("a", { class: "brand", href: "#/" }, h("span", { class: "brand-mark" }, BRAND.mark), h("span", { class: "brand-name" }, h("b", {}, BRAND.name), h("span", {}, t("pl.eyebrow")))),
    h("nav", { class: "land-nav hide-m" }, h("a", { href: "#/#features" }, t("pl.nav.features")), h("a", { href: "#/pricing" }, t("pl.nav.pricing")), h("a", { href: "#/help" }, t("help.title")), h("a", { href: "#/support" }, t("nav.support"))),
    h("div", { style: "flex:1" }), langPopover("hide-sm"), h("span", { class: "hide-sm" }, lookSwitcher()),
    signed ? h("a", { class: "btn primary", href: "#/" }, t("pl.toApp")) : h("a", { class: "btn", href: "#/signin" }, t("auth.signin")),
    signed ? null : h("a", { class: "btn primary hide-sm", href: "#/signup" }, t("pl.start")));
}
function foot() {
  const c = S.cfg ?? {};
  const doc = (kind, scope = "base") => h("a", { href: `#/legal/${kind}${scope !== "base" ? `/${scope}` : ""}` }, t(`legal.${kind}${scope !== "base" ? `.${scope}` : ""}`));
  return h("footer", { class: "foot land-foot" },
    h("div", { class: "stack tight" },
      h("b", {}, BRAND.name),
      h("span", { class: "small muted" }, [c.seller?.legalName || c.seller?.name, c.seller?.address, c.seller?.taxId ? `ID ${c.seller.taxId}` : null].filter(Boolean).join(" · ")),
      c.seller?.email ? h("a", { class: "small", href: `mailto:${c.seller.email}` }, c.seller.email) : null),
    h("div", { class: "row wrap small" }, doc("terms"), doc("privacy"), doc("dpa"), doc("terms", "eu"), doc("terms", "us"), h("a", { href: "#/pricing" }, t("pl.nav.pricing")), h("a", { href: "#/support" }, t("nav.support"))),
    h("span", { class: "small faint" }, `© ${new Date().getFullYear()} ${c.seller?.name || "KimigaeTech"}`));
}
const shellPublic = (...kids) => h("div", { class: "landing" }, top(), ...kids, foot());

const FEATS = [
  ["box", "feat.books"], ["truck", "feat.transfer"], ["camera", "feat.protocol"], ["qr", "feat.labels"],
  ["wrench", "feat.requests"], ["tool", "feat.maintenance"], ["receipt", "feat.accounting"], ["grid", "feat.reports"],
  ["key", "feat.it"], ["plan", "feat.plan"], ["shield", "feat.access"], ["globe", "feat.langs"],
];

function heroPreview() {
  const kpi = (k, v, s, tone) => h("div", { class: `kpi ${tone}` }, h("div", { class: "k" }, k), h("div", { class: "v" }, v), h("div", { class: "s" }, s));
  return h("div", { class: "card hero-preview stack" },
    h("div", { class: "row", style: "justify-content:space-between" }, h("b", {}, "Batumi Market"), h("span", { class: "badge good" }, h("span", { class: "dot" }), t("ost.active"))),
    h("div", { class: "kpis" }, kpi(t("pl.pv.units"), "1 284", t("pl.pv.sites", { n: 12 }), "accent"), kpi(t("pl.pv.transit"), "37", t("pl.pv.accept"), "info"), kpi(t("pl.pv.repair"), "9", t("pl.pv.overdue", { n: 2 }), "warn"), kpi(t("pl.pv.audit"), "98%", t("pl.pv.lastAudit"), "good")),
    h("div", { class: "list" }, [["truck", "pl.pv.l1", "accent"], ["wrench", "pl.pv.l2", "warn"], ["check", "pl.pv.l3", "good"]].map(([ic, k, tone]) => h("div", { class: "list-item" }, h("span", { class: `ic tone-${tone}` }, icon(ic)), h("span", { class: "grow" }, h("div", { class: "t1" }, t(k)), h("div", { class: "t2" }, t(`${k}.d`)))))));
}

function pricing({ compact = false } = {}) {
  const plans = S.cfg?.plans ?? [];
  const region = S.me ? null : null;
  void region;
  let cur = CUR_OF[S.acc?.region] ?? (lang.ui === "ka" ? "GEL" : "USD");
  let period = "m";
  const wrap = h("div", { class: "stack" });
  const draw = () => {
    wrap.replaceChildren(
      h("div", { class: "row wrap", style: "justify-content:center;gap:12px" },
        h("div", { class: "seg" }, ["USD", "EUR", "GEL"].map((c) => h("button", { type: "button", class: c === cur ? "on" : "", onclick: () => { cur = c; draw(); } }, c === "GEL" ? "₾ GEL" : c))),
        h("div", { class: "seg" }, ["m", "y"].map((p) => h("button", { type: "button", class: p === period ? "on" : "", onclick: () => { period = p; draw(); } }, t(`pl.per.${p}`))))),
      h("div", { class: "plans" }, plans.map((p) => planCard(p, cur, period, { compact }))));
  };
  draw();
  return wrap;
}
export function planCard(p, cur, period, { compact, action } = {}) {
  const price = p.prices?.[cur]?.[period];
  const feats = FEATURES.filter((f) => p.features?.[f]);
  return h("div", { class: `card price-plan${p.popular ? " featured" : ""}` },
    h("div", { class: "row", style: "justify-content:space-between" }, h("h3", {}, L(p.name)), p.popular ? h("span", { class: "badge accent" }, t("pl.popular")) : null),
    h("p", { class: "small muted" }, L(p.text)),
    h("div", {}, h("span", { class: "price" }, money(price, cur)), h("span", { class: "muted small" }, ` / ${t(`pl.per1.${period}`)}`)),
    period === "y" && p.prices?.[cur]?.m ? h("div", { class: "tiny good-text" }, t("pl.save", { n: Math.round(100 - (price / (p.prices[cur].m * 12)) * 100) })) : null,
    h("ul", {},
      ["units", "sites", "members", "storageMb"].map((k) => h("li", {}, icon("check", "sm"), h("span", {}, h("b", {}, limitText(k, p.limits?.[k])), " ", t(`lim.${k}`).toLowerCase()))),
      compact ? null : feats.map((f) => h("li", {}, icon("check", "sm"), t(`feature.${f}`))),
      p.trialDays ? h("li", {}, icon("star", "sm"), t("pl.trialDays", { n: p.trialDays })) : null),
    action ?? h("a", { class: `btn ${p.popular ? "primary" : ""} block`, href: S.me ? "#/" : "#/signup" }, t("pl.start")));
}

async function landing() {
  const c = S.cfg ?? {};
  const land = c.landing ?? {};
  const announce = L(land.announce);
  return shellPublic(
    announce ? h("div", { class: "announce" }, icon("star", "sm"), " ", announce) : null,
    h("section", { class: "landing-hero" },
      h("div", { class: "stack" },
        h("span", { class: "badge accent", style: "align-self:flex-start" }, t("pl.badge")),
        h("h1", {}, L(land.title) || t("pl.title")),
        h("p", { class: "lead" }, L(land.lead) || t("pl.lead")),
        h("div", { class: "row wrap" }, h("a", { class: "btn primary lg", href: "#/signup" }, t("pl.startTrial")), h("a", { class: "btn lg", href: "#/pricing" }, t("pl.seePricing"))),
        h("ul", { class: "land-points" }, ["pl.p1", "pl.p2", "pl.p3"].map((k) => h("li", {}, icon("check", "sm"), t(k))))),
      heroPreview()),
    h("section", { class: "landing-feats", id: "features" }, FEATS.map(([ic, k]) => h("div", { class: "feat" }, h("div", { class: "ic" }, icon(ic)), h("b", {}, t(k)), h("p", {}, t(`${k}.d`))))),
    h("section", { class: "land-band" }, h("h2", {}, t("pl.how")),
      h("ol", { class: "land-steps" }, [1, 2, 3, 4].map((i) => h("li", {}, h("span", { class: "n" }, i), h("div", {}, h("b", {}, t(`pl.step${i}`)), h("p", { class: "small muted" }, t(`pl.step${i}.d`))))))),
    h("section", { class: "land-band" }, h("h2", {}, t("pl.regions")),
      h("div", { class: "regions" }, ["US", "EU", "GE"].map((r) => h("div", { class: "card stack tight region-card" },
        h("div", { class: "row" }, h("span", { class: "region-flag" }, r), h("b", {}, t(`region.${r}`)), h("span", { class: "badge mute" }, CUR_OF[r])),
        h("p", { class: "small muted" }, t(`pl.region.${r}`)))))),
    h("section", { class: "land-band", id: "pricing" }, h("h2", {}, t("pl.nav.pricing")), h("p", { class: "muted" }, t("pl.pricingLead")), pricing({ compact: true })),
    h("section", { class: "land-band" }, h("h2", {}, t("pl.faq")),
      h("div", { class: "faq" }, [1, 2, 3, 4, 5, 6].map((i) => h("details", { class: "card" }, h("summary", {}, h("b", {}, t(`pl.q${i}`))), h("p", { class: "small muted" }, t(`pl.a${i}`)))))),
    h("section", { class: "land-cta" }, h("h2", {}, t("pl.ctaTitle")), h("p", { class: "muted" }, t("pl.ctaText")), h("a", { class: "btn primary lg", href: "#/signup" }, t("pl.startTrial"))));
}

async function pricingPage() {
  return shellPublic(h("section", { class: "land-band" },
    h("h1", {}, t("pl.nav.pricing")), h("p", { class: "muted" }, t("pl.pricingLead")), pricing(),
    h("div", { class: "card stack tight" }, h("b", {}, t("pl.compare")), compareTable())));
}
function compareTable() {
  const plans = S.cfg?.plans ?? [];
  return h("div", { class: "table-wrap" }, h("table", { class: "t keep" },
    h("thead", {}, h("tr", {}, h("th", {}, ""), plans.map((p) => h("th", {}, L(p.name))))),
    h("tbody", {},
      LIMITS.map((k) => h("tr", {}, h("td", {}, t(`lim.${k}`)), plans.map((p) => h("td", { class: "num" }, limitText(k, p.limits?.[k]))))),
      FEATURES.map((f) => h("tr", {}, h("td", {}, t(`feature.${f}`)), plans.map((p) => h("td", {}, p.features?.[f] ? icon("check", "sm") : h("span", { class: "faint" }, "—"))))))));
}

async function legalPage(route) {
  const [kind, scope = "base"] = route.params;
  const d = await api("GET", `legal/${kind}?scope=${scope}`).catch(() => null);
  const { markdown } = await import("./pages/docs.js");
  const body = h("div", { class: "prose" });
  body.innerHTML = d ? markdown(d.body.replace(/\(#\/legal\/(\w+)\)/g, "(#/legal/$1)")) : `<p>${t("ui.notFound")}</p>`;
  const page = h("section", { class: "land-band narrow-band" }, d ? h("p", { class: "small muted" }, t("legal.version", { v: d.version, date: new Date(d.publishedAt).toLocaleDateString() })) : null, h("div", { class: "card" }, body));
  return S.me ? page : shellPublic(page);
}

// ---------- sign-in, sign-up, the first owner ----------
async function authPage(route) {
  const acc = await import("./pages/account.js");
  const view = route.name;
  let card;
  if (view === "signup") {
    const country = select("country", [["", t("pl.chooseCountry")], ...COUNTRIES], "");
    const company = h("input", { autocomplete: "organization", placeholder: t("ph.company") });
    const accept = h("input", { type: "checkbox" });
    const regionHint = h("p", { class: "tiny faint" }, t("pl.countryHint"));
    country.addEventListener("change", () => { const r = regionOfCountry(country.value); regionHint.textContent = r ? t(`pl.regionPicked.${r}`) : t("pl.countryHint"); });
    card = acc.signupCard(S.cfg, {
      fields: [field(t("pl.country"), country, { req: true }), regionHint, field(t("pl.companyOptional"), company, { hint: t("pl.companyHint") }),
        h("label", { class: "check" }, accept, h("span", {}, t("pl.accept1"), " ", h("a", { href: "#/legal/terms", target: "_blank" }, t("legal.terms")), ", ", h("a", { href: "#/legal/privacy", target: "_blank" }, t("legal.privacy")), " ", t("pl.accept2")))],
      check: () => (!country.value ? "err.region" : !accept.checked ? "err.acceptTerms" : null),
      collect: () => ({ country: country.value, company: company.value.trim() || null, accept: accept.checked }),
    });
  } else if (view === "setup") card = await setupCard(route.query);
  else if (view === "forgot") card = acc.forgotCard();
  else if (view === "reset") card = acc.resetCard(route.query);
  else if (view === "invite") card = await acc.inviteCard(route.query);
  else card = acc.signinCard(route.query);
  const demo = S.cfg?.demo && view === "signin" ? demoCard() : null;
  return shellPublic(h("section", { class: demo ? "landing-hero" : "auth-only" }, demo ? h("div", { class: "stack" }, h("span", { class: "badge accent", style: "align-self:flex-start" }, t("demo.badge")), h("h1", {}, t("demo.saasTitle")), h("p", { class: "lead" }, t("demo.saasLead")), demo) : null, card));
}
async function setupCard(q) {
  const token = q.get("t");
  const ok = await api("GET", `auth/setup?t=${encodeURIComponent(token ?? "")}`).then(() => true).catch(() => false);
  if (!ok) return h("div", { class: "card auth-card stack" }, h("h2", {}, t("setup.title")), h("div", { class: "note bad" }, t("err.linkExpired")));
  const { passwordInput } = await import("./pages/account.js");
  const name = h("input", { required: true, autocomplete: "name" });
  const login = h("input", { required: true, value: "owner", pattern: "[a-z0-9][a-z0-9._\\-]{1,39}" });
  const email = h("input", { type: "email", required: true, autocomplete: "email" });
  const pw = passwordInput({ who: () => ({ email: email.value, name: name.value, login: login.value }) });
  const err = h("div", { class: "note bad hidden" });
  return h("form", { class: "card auth-card stack", onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api("POST", "auth/setup", { token, name: name.value, login: login.value, email: email.value, password: pw.input.value, lang: lang.ui });
      await api("POST", "auth/signin", { login: login.value, password: pw.input.value });
      location.hash = "#/"; location.reload();
    } catch (x) { err.textContent = errText(x); err.classList.remove("hidden"); }
  } }, h("h2", {}, t("setup.title")), h("p", { class: "small muted" }, t("setup.text")),
  field(t("auth.name"), name, { req: true }), field(t("auth.newLogin"), login, { req: true }), field(t("auth.email"), email, { req: true }), field(t("auth.password"), pw.el, { req: true }), err,
  h("button", { class: "btn primary block lg" }, t("setup.go")));
}
/** The demo: every account one click away; people of organizations open their organization. */
function demoCard() {
  const list = S.cfg?.demoAccounts ?? [];
  const groups = [["team", t("demo.g.team")], ["client", t("demo.g.client")], ["org", t("demo.g.org")]];
  return h("section", { class: "card stack demo-card" },
    h("div", {}, h("h2", {}, t("demo.title")), h("p", { class: "muted small", style: "margin-top:4px" }, t("demo.saasText"))),
    groups.map(([g, title]) => {
      const items = list.filter((a) => a.group === g);
      if (!items.length) return null;
      return h("div", { class: "stack tight" }, h("div", { class: "eyebrow" }, title), h("div", { class: "demo-list" }, items.map((a) => h("button", {
        type: "button", class: "demo-row",
        onclick: async () => {
          try {
            if (a.org) {
              await fetch(`/o/${a.org}/api/auth/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login: a.login, password: a.password }) });
              location.href = `/o/${a.org}/#/`;
            } else {
              await api("POST", "auth/signin", { login: a.login, password: a.password });
              location.hash = "#/"; location.reload();
            }
          } catch (e) { toast(errText(e), true); }
        },
      }, avatar(a.name), h("span", {}, h("b", {}, a.name), h("div", { class: "small muted" }, L(a.note))), h("span", { class: `badge ${a.tone ?? "info"}` }, L(a.role))))));
    }),
    h("p", { class: "tiny faint" }, t("demo.saasReset")));
}

// ---------- the signed-in shell ----------
const CLIENT_NAV = [["#/", "grid", "pl.n.orgs", ["home", "org"]], ["#/billing", "receipt", "pl.n.billing", ["billing", "invoice"]], ["#/support", "chat", "nav.support", ["support"]], ["#/help", "help", "help.title", ["help"]]];
const CONSOLE_NAV = [
  ["#/", "home", "con.n.dash", ["home"], "read"], ["#/console/orgs", "store", "con.n.orgs", ["corgs", "corg"], "read"], ["#/console/accounts", "users", "con.n.accounts", ["caccounts", "caccount"], "read"],
  ["#/console/invoices", "receipt", "con.n.invoices", ["cinvoices", "cinvoice", "cpayments"], "read"], ["#/console/plans", "layers", "con.n.plans", ["cplans"], "read"],
  ["#/support", "chat", "nav.support", ["support"], "support"],
  ["group", "", "con.g.site"], ["#/console/content", "edit", "con.n.content", ["ccontent"], "content"], ["#/console/legal", "list", "con.n.legal", ["clegal"], "legal"],
  ["group", "", "con.g.setup"], ["#/console/team", "shield", "con.n.team", ["cteam"], "team"], ["#/console/settings", "settings", "con.n.settings", ["csettings"], "settings"], ["#/console/cells", "map", "con.n.cells", ["ccells"], "cells"],
  ["#/admin", "key", "con.n.signin", ["admin"], "settings"], ["#/console/log", "clock", "con.n.log", ["clog"], "read"],
];
function sidebar(route) {
  const team = !!S.me.user.role;
  const nav = team ? CONSOLE_NAV.filter((n) => n[0] === "group" || S.me.rights.includes(n[4])) : CLIENT_NAV;
  return h("aside", { class: "side" },
    h("a", { class: "brand", href: "#/" }, h("span", { class: "brand-mark" }, BRAND.mark), h("span", { class: "brand-name" }, h("b", {}, BRAND.name), h("span", {}, team ? t("con.title") : t("pl.clientArea")))),
    h("nav", { class: "nav" }, nav.map(([href, ic, key, names]) => href === "group" ? h("div", { class: "nav-group" }, t(key))
      : h("a", { class: `nav-item${names.includes(route.name) ? " on" : ""}`, href, title: t(key) }, icon(ic), h("span", { class: "nav-text" }, t(key))))),
    h("div", { class: "side-foot" }, h("div", { class: "tiny faint", style: "padding:0 10px" }, BRAND.poweredBy?.label ?? BRAND.name)));
}
function topbar() {
  return h("header", { class: "topbar" },
    h("a", { class: "top-brand", href: "#/", "aria-label": BRAND.name }, h("span", { class: "brand-mark" }, BRAND.mark)),
    h("b", { class: "hide-sm" }, S.me.user.role ? t(`role.${S.me.user.role}`) : S.me.account?.legalName || S.me.user.name),
    h("div", { class: "spacer" }),
    S.me.user.role ? null : h("a", { class: "btn primary hide-sm", href: "#/?new=1" }, icon("plus"), h("span", { class: "hide-m" }, t("pl.newOrg"))),
    langPopover("hide-sm"), h("span", { class: "hide-sm" }, lookSwitcher()), userMenu());
}
function userMenu() {
  return h("details", { class: "pop-wrap" },
    h("summary", { class: "icon-btn", title: S.me.user.name }, icon("user")),
    h("div", { class: "pop menu" },
      h("div", { class: "who" }, h("b", {}, S.me.user.name), h("div", { class: "small muted mono" }, S.me.user.login), h("div", { class: "small muted" }, S.me.user.role ? t(`role.${S.me.user.role}`) : t("kind.client"))),
      h("hr"),
      h("a", { href: "#/profile" }, icon("user", "sm"), t("nav.profile")),
      S.me.user.role ? null : h("a", { href: "#/billing" }, icon("receipt", "sm"), t("pl.n.billing")),
      h("a", { href: "#/help" }, icon("help", "sm"), t("help.title")),
      h("div", { style: "padding:6px 10px" }, lookSwitcher(true)),
      h("hr"),
      h("button", { type: "button", onclick: async () => { await api("POST", "auth/signout").catch(() => {}); location.hash = "#/"; location.reload(); } }, icon("logout", "sm"), t("auth.signout"))));
}
function tabbar(route) {
  const nav = (S.me.user.role ? CONSOLE_NAV.filter((n) => n[0] !== "group" && S.me.rights.includes(n[4])) : CLIENT_NAV).slice(0, 4);
  return h("nav", { class: "tabbar" }, nav.map(([href, ic, key, names]) => h("a", { class: `tab${names.includes(route.name) ? " on" : ""}`, href }, icon(ic), h("span", {}, t(key)))),
    h("button", { class: "tab", type: "button", onclick: (e) => { e.stopPropagation(); document.querySelector(".shell")?.classList.toggle("nav-open"); } }, icon("menu"), h("span", {}, t("top.menu"))));
}

// ---------- routes ----------
const ROUTES = [
  [/^\/?$/, "home"], [/^\/pricing$/, "pricing"], [/^\/signin$/, "signin"], [/^\/signup$/, "signup"], [/^\/forgot$/, "forgot"], [/^\/reset$/, "reset"], [/^\/invite$/, "invite"], [/^\/setup$/, "setup"],
  [/^\/legal\/(\w+)(?:\/(\w+))?$/, "legal"], [/^\/help(?:\/(\w+))?$/, "help"], [/^\/support(?:\/(\w+))?$/, "support"], [/^\/profile$/, "profile"],
  [/^\/orgs\/(\w+)$/, "org"], [/^\/billing$/, "billing"], [/^\/invoices(?:\/(\w+))?$/, "invoice"],
  [/^\/console\/orgs$/, "corgs"], [/^\/console\/orgs\/(\w+)$/, "corg"], [/^\/console\/accounts$/, "caccounts"], [/^\/console\/accounts\/(\w+)$/, "caccount"],
  [/^\/console\/invoices$/, "cinvoices"], [/^\/console\/invoices\/(\w+)$/, "cinvoice"], [/^\/console\/payments$/, "cpayments"], [/^\/console\/plans$/, "cplans"],
  [/^\/console\/content$/, "ccontent"], [/^\/console\/legal$/, "clegal"], [/^\/console\/team$/, "cteam"], [/^\/console\/settings$/, "csettings"], [/^\/console\/cells$/, "ccells"], [/^\/console\/log$/, "clog"],
  [/^\/admin(?:\/(\w+))?$/, "admin"],
];
function parseRoute() {
  const raw = location.hash.slice(1) || "/";
  const [path, qs = ""] = raw.split("?");
  for (const [re, name] of ROUTES) { const m = path.match(re); if (m) return { name, params: m.slice(1).filter((x) => x !== undefined), query: new URLSearchParams(qs), path }; }
  return { name: "notfound", params: [], query: new URLSearchParams(qs), path };
}

let seq = 0;
async function render() {
  const my = ++seq;
  const route = parseRoute();
  let page;
  try {
    if (!S.me) {
      page = route.name === "pricing" ? await pricingPage()
        : route.name === "legal" ? await legalPage(route)
          : ["signin", "signup", "forgot", "reset", "invite", "setup"].includes(route.name) ? await authPage(route)
            : route.name === "help" ? shellPublic(await (await import("./pages/docs.js")).help(route))
              : route.name === "support" ? shellPublic(await (await import("./pages/support.js")).support(route))
                : route.name === "home" ? await landing() : await authPage({ ...route, name: "signin" });
      if (my === seq) { app.replaceChildren(page); if (route.path === "/" && location.hash.includes("#features")) document.getElementById("features")?.scrollIntoView(); }
      return;
    }
    page = await signedPage(route);
  } catch (e) {
    console.error(e);
    page = h("div", { class: "page" }, h("div", { class: "note bad" }, icon("alert"), errText(e)));
  }
  if (my !== seq) return;
  if (route.name === "pricing" || route.name === "legal" && !S.me) { app.replaceChildren(page); return; }
  const acc = await import("./pages/account.js");
  app.replaceChildren(h("div", { class: "shell", onclick: (e) => { if (e.target === e.currentTarget) e.currentTarget.classList.remove("nav-open"); } },
    sidebar(route), h("div", { class: "main" }, acc.verifyBar(), topbar(), page), tabbar(route)));
  if (!route.query.has("keep")) window.scrollTo(0, 0);
}
export const rerender = () => render();

async function signedPage(route) {
  const team = !!S.me.user.role;
  const acc = await import("./pages/account.js");
  if (route.name === "profile") return acc.profile(route);
  if (route.name === "support") return (await import("./pages/support.js")).support(route);
  if (route.name === "help") return (await import("./pages/docs.js")).help(route);
  if (route.name === "legal") return legalPage(route);
  if (route.name === "pricing") return h("div", { class: "page" }, pricing());
  if (route.name === "admin") return (await import("./pages/admin.js")).admin(route);
  // What a client has to do first: confirm the e-mail, accept new versions of the documents.
  if (!team && S.me.gates?.includes("email")) return acc.channelsPage();
  if (!team && S.me.gates?.includes("terms")) return acceptPage();
  if (team) {
    const c = await import("./pages/console.js");
    const fn = { home: c.dashboard, corgs: c.orgs, corg: c.org, caccounts: c.accounts, caccount: c.account, cinvoices: c.invoices, cinvoice: c.invoice, cpayments: c.payments, cplans: c.plans, ccontent: c.content, clegal: c.legal, cteam: c.team, csettings: c.settings, ccells: c.cells, clog: c.log }[route.name];
    return fn ? fn(route) : notFound();
  }
  const c = await import("./pages/client.js");
  const fn = { home: c.home, org: c.org, billing: c.billing, invoice: c.invoice }[route.name];
  return fn ? fn(route) : notFound();
}
const notFound = () => h("div", { class: "page" }, h("div", { class: "empty" }, icon("alert"), h("b", {}, t("ui.notFound")), h("a", { class: "btn", href: "#/" }, t("nav.home"))));

function acceptPage() {
  const docs = S.me.toAccept ?? [];
  return h("div", { class: "page narrow" }, h("div", { class: "card stack" },
    h("h2", {}, t("legal.newTitle")), h("p", { class: "muted" }, t("legal.newText")),
    h("ul", {}, docs.map((d) => h("li", {}, h("a", { href: `#/legal/${d.kind}${d.scope !== "base" ? `/${d.scope}` : ""}`, target: "_blank" }, d.title), ` · v${d.version}`))),
    h("button", { class: "btn primary", onclick: async () => { await api("POST", "legal/accept", { ids: docs.map((d) => d.id) }); S.me = await api("GET", "auth/me"); render(); } }, t("legal.accept"))));
}

export async function start() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("/sw.js").catch(() => {});
  S.cfg = await loadConfig();
  fetch("/api/rates").then((r) => r.json()).then((r) => { rates.gel = r.gel; rates.date = r.date; }).catch(() => {});
  try {
    S.me = await api("GET", "auth/me");
    S.acc = S.me.account;
  } catch (e) {
    if (e.status !== 401) toast(errText(e), true);
    S.me = null;
  }
  const q = new URLSearchParams(location.hash.split("?")[1] ?? "");
  if (q.get("org") === "missing") toast(t("err.orgNotFound"), true);
  addEventListener("hashchange", () => { document.querySelector(".shell")?.classList.remove("nav-open"); render(); });
  render();
}
