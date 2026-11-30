// Shell: router, sidebar, top bar with the appearance switcher and the language / currency popover.
import { h, icon, toast, errText, rates } from "./ui.js";
import { t, lang, setLang } from "./i18n.js";
import { api, loadConfig, mode, leaveDemo, ORG, BASE } from "./api.js";
import { S, loadBoot, can, go, kindName } from "./state.js";
import { BRAND } from "/shared/brand.js";

const app = document.getElementById("app");
const ROUTES = [
  [/^\/?$/, "home"], [/^\/units$/, "units"], [/^\/units\/(\w+)$/, "unit"],
  [/^\/ops$/, "ops"], [/^\/ops\/new(?:\/(\w+))?$/, "opNew"], [/^\/ops\/(\w+)$/, "op"], [/^\/ops\/(\w+)\/print$/, "opPrint"],
  [/^\/catalog(?:\/(\w+))?$/, "catalog"], [/^\/models\/(\w+)$/, "model"],
  [/^\/sites$/, "sites"], [/^\/sites\/(\w+)$/, "site"], [/^\/sites\/(\w+)\/plan\/(\w+)$/, "plan"],
  [/^\/map$/, "map"], [/^\/people$/, "people"], [/^\/people\/(\w+)$/, "person"],
  [/^\/settings(?:\/(\w+))?$/, "settings"], [/^\/admin(?:\/(\w+))?$/, "admin"], [/^\/profile$/, "profile"],
  [/^\/requests(?:\/(\w+))?$/, "requests"], [/^\/contractors$/, "contractors"], [/^\/maintenance$/, "maintenance"], [/^\/reports$/, "reports"],
  [/^\/it(?:\/(\w+))?$/, "it"], [/^\/sites\/(\w+)\/floor\/([^/]+)$/, "floor"],
  [/^\/notices$/, "notices"], [/^\/start$/, "start"], [/^\/help(?:\/(\w+))?$/, "help"], [/^\/support(?:\/(\w+))?$/, "support"], [/^\/labels$/, "labels"], [/^\/scan\/(.+)$/, "scan"], [/^\/import$/, "importPage"], [/^\/accounting$/, "accounting"],
];
const MODULES = {
  home: () => import("./pages/home.js"), units: () => import("./pages/units.js"), unit: () => import("./pages/units.js"),
  ops: () => import("./pages/ops.js"), opNew: () => import("./pages/opnew.js"), op: () => import("./pages/ops.js"), opPrint: () => import("./pages/ops.js"),
  catalog: () => import("./pages/catalog.js"), model: () => import("./pages/catalog.js"),
  sites: () => import("./pages/sites.js"), site: () => import("./pages/sites.js"), plan: () => import("./pages/plan.js"),
  map: () => import("./pages/map.js"), people: () => import("./pages/people.js"), person: () => import("./pages/people.js"),
  settings: () => import("./pages/settings.js"), admin: () => import("./pages/admin.js"), support: () => import("./pages/support.js"), profile: () => import("./pages/account.js"), notices: () => import("./pages/account.js"),
  requests: () => import("./pages/requests.js"), contractors: () => import("./pages/service.js"), maintenance: () => import("./pages/service.js"),
  reports: () => import("./pages/reports.js"), it: () => import("./pages/it.js"), floor: () => import("./pages/floor.js"),
  start: () => import("./pages/start.js"), help: () => import("./pages/docs.js"),
  labels: () => import("./pages/labels.js"), scan: () => import("./pages/labels.js"), importPage: () => import("./pages/import.js"), accounting: () => import("./pages/accounting.js"),
};

// ---------- look: theme, style, palette ----------
const PALETTES = { graphite: ["#2f3640", "#c3cad6"], sea: ["#1f5fbf", "#7fb0ff"], adjara: ["#1f6b4e", "#e0a526"], clay: ["#b5532f", "#f0eee6"], plum: ["#7a3a92", "#cf95e6"] };
const look = () => ({ theme: document.documentElement.dataset.theme, style: document.documentElement.dataset.style, palette: document.documentElement.dataset.palette });
function setLook(patch) {
  const v = { ...look(), ...patch };
  Object.assign(document.documentElement.dataset, v);
  localStorage.setItem("iams.look", JSON.stringify(v));
  document.querySelectorAll("[data-look]").forEach((el) => el.replaceWith(lookSwitcher(el.dataset.look === "flat")));
  window.dispatchEvent(new CustomEvent("look"));
}
export function lookSwitcher(flat = false) {
  const { theme, style, palette } = look();
  const themeBtn = h("button", { class: "icon-btn look-theme", type: "button", title: t(theme === "dark" ? "look.toLight" : "look.toDark"), onclick: () => setLook({ theme: theme === "dark" ? "light" : "dark" }) }, icon(theme === "dark" ? "moon" : "sun"));
  const styles = h("div", { class: "seg" }, ["soft", "strict"].map((s) => h("button", { type: "button", class: s === style ? "on" : "", onclick: () => setLook({ style: s }) }, t(`look.${s}`))));
  const pals = h("div", { class: "look-pal" }, Object.entries(PALETTES).map(([p, [a, b]]) => h("button", { type: "button", class: `pal${p === palette ? " on" : ""}`, title: t(`pal.${p}`), "aria-label": t(`pal.${p}`), style: `--a:${a};--b:${b}`, onclick: () => setLook({ palette: p }) })));
  if (flat) return h("div", { class: "look-flat", "data-look": "flat" }, h("div", { class: "row" }, themeBtn, styles), pals);
  return h("div", { class: "look", role: "group", "aria-label": t("look.title"), "data-look": "hover" }, h("div", { class: "look-inner" }, themeBtn, h("div", { class: "look-more" }, styles, pals)));
}

// ---------- languages and currency ----------
const LANG_NAMES = { ka: "ქართული", en: "English", ru: "Русский" };
const langSeg = (vals, cur, on, labels = {}) => h("div", { class: "seg" }, vals.map((v) => h("button", { type: "button", class: v === cur ? "on" : "", title: labels[v] ?? "", onclick: () => on(v) }, v === "auto" ? t("lang.auto") : v === "GEL" ? "₾ GEL" : v.toUpperCase())));
/** Language and currency rows: in the popover of the top bar, and (short) in the account menu on a phone. */
function langRows(short = false) {
  const common = lang.data === "auto" ? lang.ui : lang.data === lang.ui ? lang.ui : null;
  return [
    h("div", { class: "pop-row" }, h("span", { class: "eyebrow" }, t("lang.common")), langSeg(["ka", "en", "ru"], common, (v) => { setLang({ ui: v, data: "auto" }); rerender(); }, LANG_NAMES)),
    short ? null : h("hr", { style: "margin:2px 0" }),
    short ? null : h("div", { class: "pop-row" }, h("span", { class: "eyebrow" }, t("lang.ui")), langSeg(["ka", "en", "ru"], lang.ui, (v) => { setLang({ ui: v }); rerender(); }, LANG_NAMES)),
    short ? null : h("div", { class: "pop-row" }, h("span", { class: "eyebrow" }, t("lang.data")), langSeg(["auto", "ka", "en", "ru"], lang.data, (v) => { setLang({ data: v }); rerender(); }, LANG_NAMES)),
    h("div", { class: "pop-row" }, h("span", { class: "eyebrow" }, t("lang.currency")), langSeg(["auto", "GEL", "USD", "EUR", "RUB"], lang.cur, (v) => { setLang({ cur: v }); rerender(); })),
    short ? null : h("p", { class: "tiny faint" }, t("lang.hint", { cur: rates.base, date: rates.date ?? "—" }))];
}
export function langPopover(cls = "") {
  const label = lang.data === "auto" || lang.data === lang.ui ? lang.ui.toUpperCase() : `${lang.ui.toUpperCase()} / ${lang.data.toUpperCase()}`;
  return h("details", { class: `pop-wrap ${cls}` }, h("summary", { class: "lang-btn", title: t("lang.title") }, icon("globe", "sm"), label, lang.cur !== "auto" ? h("span", { class: "faint" }, ` · ${lang.cur}`) : null), h("div", { class: "pop" }, langRows()));
}
document.addEventListener("click", (e) => document.querySelectorAll("details.pop-wrap[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; }));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { document.querySelectorAll("details.pop-wrap[open]").forEach((d) => (d.open = false)); toggleNav(false); } });

// ---------- shell ----------
let counts = { ops: 0, requests: 0, support: 0 };
function navItem(href, ic, label, active, count) {
  return h("a", { class: `nav-item${active ? " on" : ""}`, href, title: label, "aria-current": active ? "page" : null }, icon(ic), h("span", { class: "nav-text" }, label), count ? h("span", { class: "count" }, count) : null);
}
function sidebar(route) {
  const r = route.name;
  const on = (...names) => names.includes(r);
  const admin = S.me.user.kind === "admin";
  return h("aside", { class: "side" },
    h("a", { class: "brand", href: "#/" }, h("span", { class: "brand-mark" }, BRAND.mark), h("span", { class: "brand-name" }, h("b", {}, BRAND.name), h("span", {}, S.me.name))),
    h("nav", { class: "nav" },
      navItem("#/", "home", t("nav.home"), on("home")),
      navItem("#/units", "box", t("nav.units"), on("units", "unit")),
      navItem("#/ops", "list", t("nav.ops"), on("ops", "op", "opNew"), counts.ops),
      can("request") ? navItem("#/requests", "wrench", t("nav.requests"), on("requests", "contractors"), counts.requests) : null,
      can("service") || can("request_manage") ? navItem("#/maintenance", "tool", t("nav.maintenance"), on("maintenance")) : null,
      can("it") ? navItem("#/it", "key", t("nav.it"), on("it")) : null,
      can("export") ? navItem("#/reports", "grid", t("nav.reports"), on("reports")) : null,
      can("export") ? navItem("#/accounting", "receipt", t("nav.accounting"), on("accounting")) : null,
      h("div", { class: "nav-group" }, t("nav.g.places")),
      navItem("#/sites", "store", t("nav.sites"), on("sites", "site", "plan")),
      navItem("#/map", "map", t("nav.map"), on("map")),
      navItem("#/people", "users", t("nav.people"), on("people", "person")),
      h("div", { class: "nav-group" }, t("nav.g.setup")),
      navItem("#/catalog", "layers", t("nav.catalog"), on("catalog", "model")),
      can("settings") || can("users") || can("history") ? navItem("#/settings", "settings", t("nav.settings"), on("settings")) : null,
      admin ? navItem("#/admin", "shield", t("nav.admin"), on("admin")) : null,
      h("a", { class: "nav-item", href: "/#/support", target: "_blank", rel: "noopener", title: t("nav.support") }, icon("chat"), h("span", { class: "nav-text" }, t("nav.support")))),
    h("div", { class: "side-foot" },
      S.me.user.owner ? h("a", { class: "nav-item", href: "/#/", title: t("org.toPlatform") }, icon("grid"), h("span", { class: "nav-text" }, t("org.toPlatform"))) : null,
      BRAND.poweredBy ? h("a", { class: "tiny faint", style: "padding:0 10px", href: BRAND.poweredBy.url, target: "_blank", rel: "noopener" }, BRAND.poweredBy.label) : h("div", { class: "tiny faint", style: "padding:0 10px" }, BRAND.name)));
}
function userMenu() {
  return h("details", { class: "pop-wrap" },
    h("summary", { class: "icon-btn", title: S.me.user.name }, icon("user")),
    h("div", { class: "pop menu" },
      h("div", { class: "who" }, h("b", {}, S.me.user.name), h("div", { class: "small muted mono" }, S.me.user.login), h("div", { class: "small muted" }, kindName(S.me.user.kind), " · ", S.me.name)),
      h("hr"),
      h("a", { href: "#/profile" }, icon("user", "sm"), t("nav.profile")),
      h("a", { href: "#/help" }, icon("help", "sm"), t("help.title")),
      h("a", { href: "/#/support", target: "_blank", rel: "noopener" }, icon("chat", "sm"), t("nav.support")),
      can("settings") ? h("a", { href: "#/start" }, icon("star", "sm"), t("start.title")) : null,
      h("div", { style: "padding:6px 10px" }, lookSwitcher(true)),
      h("div", { class: "only-sm menu-lang" }, langRows(true)),
      h("hr"),
      h("button", { type: "button", onclick: signOut }, icon("logout", "sm"), mode.local ? t("demo.leave") : t("auth.signout"))));
}
async function signOut() {
  await api("POST", "auth/signout").catch(() => {});
  if (mode.local) leaveDemo();
  location.href = `${BASE}/#/`;
  location.reload();
}
function topbar() {
  const q = h("input", { type: "search", placeholder: t("top.search"), "aria-label": t("top.search"), onkeydown: (e) => { if (e.key === "Enter") go(`#/units?q=${encodeURIComponent(q.value.trim())}`); } });
  return h("header", { class: "topbar" },
    h("a", { class: "top-brand", href: "#/", "aria-label": BRAND.name }, h("span", { class: "brand-mark" }, BRAND.mark)),
    h("div", { class: "search" }, icon("search", "sm"), q),
    h("button", { class: "icon-btn", type: "button", title: t("scan.title"), onclick: async () => {
      const { scanDialog } = await import("./media.js");
      const code = await scanDialog();
      if (code) go(`#/scan/${encodeURIComponent(code)}`);
    } }, icon("scan")),
    h("div", { class: "spacer" }),
    canOperate() ? h("a", { class: "btn primary hide-sm", href: "#/ops/new" }, icon("plus"), h("span", { class: "hide-m" }, t("op.new"))) : null,
    BRAND.whatsNew ? h("span", { class: "hide-sm" }, newsSlot()) : null, bellSlot(), langPopover("hide-sm"), h("span", { class: "hide-sm" }, lookSwitcher()), userMenu());
}
const canOperate = () => S.boot.perms.some((p) => ["receive", "transfer", "assign", "repair", "service", "dispose_request", "audit"].includes(p));
const toggleNav = (open) => document.querySelector(".shell")?.classList.toggle("nav-open", open);
/** Phone: the main sections at the bottom, the new operation in the middle, everything else behind "Menu". */
function tabbar(route) {
  const on = (...names) => names.includes(route.name);
  const tab = (href, ic, label, active, count) => h("a", { class: `tab${active ? " on" : ""}`, href, "aria-current": active ? "page" : null }, icon(ic), h("span", {}, label), count ? h("span", { class: "count" }, count) : null);
  const third = can("request") ? tab("#/requests", "wrench", t("nav.requests"), on("requests", "contractors"), counts.requests) : tab("#/sites", "store", t("nav.sites"), on("sites", "site", "plan", "floor"));
  return h("nav", { class: "tabbar", "aria-label": t("top.menu") },
    tab("#/", "home", t("nav.home"), on("home")),
    tab("#/units", "box", t("nav.units"), on("units", "unit")),
    canOperate() ? h("a", { class: "tab tab-plus", href: "#/ops/new", title: t("op.new"), "aria-label": t("op.new") }, h("span", { class: "plus" }, icon("plus"))) : tab("#/ops", "list", t("nav.ops"), on("ops", "op"), counts.ops),
    canOperate() ? tab("#/ops", "list", t("nav.ops"), on("ops", "op", "opNew"), counts.ops) : third,
    h("button", { class: "tab", type: "button", onclick: (e) => { e.stopPropagation(); toggleNav(); } }, icon("menu"), h("span", {}, t("top.menu")), !canOperate() || !counts.requests ? null : h("span", { class: "count dot" })));
}
/**
 * "What's new" (when the brand turns it on): entries of /whatsnew.json —
 * [{ "date": "2026-12-01", "title": { "en": "…", "ru": "…", "ka": "…" }, "text": { … } }], newest first.
 */
function newsSlot() {
  const slot = h("span");
  fetch("/whatsnew.json").then((r) => r.json()).then((list) => {
    if (!Array.isArray(list) || !list.length) return;
    const seen = localStorage.getItem("iams.news") ?? "";
    const fresh = list.filter((x) => x.date > seen).length;
    const pick = (v) => (typeof v === "string" ? v : v?.[lang.ui] ?? v?.en ?? "");
    const pop = h("div", { class: "pop menu wide-pop" }, h("div", { class: "notice-list" }, list.slice(0, 20).map((x) => h("div", { class: "notice" },
      h("span", { class: "dot" }), h("span", { class: "grow" }, h("b", {}, pick(x.title)), h("span", { class: "small muted" }, pick(x.text))), h("span", { class: "tiny faint" }, x.date)))));
    const d = h("details", { class: "pop-wrap" }, h("summary", { class: "icon-btn bell", title: t("news.title") }, icon("star"), fresh ? h("span", { class: "bell-dot" }, fresh) : null), pop);
    d.addEventListener("toggle", () => { if (d.open) { localStorage.setItem("iams.news", list[0].date); d.querySelector(".bell-dot")?.remove(); } });
    slot.replaceChildren(d);
  }).catch(() => {});
  return slot;
}
/** The bell loads its notices after the page is drawn. */
function bellSlot() {
  const slot = h("span", { class: "bell-slot" });
  import("./pages/account.js").then(async (m) => slot.replaceChildren(await m.noticeBell())).catch(() => {});
  return slot;
}

// ---------- router ----------
function parseRoute() {
  const [path, qs = ""] = (location.hash.slice(1) || "/").split("?");
  for (const [re, name] of ROUTES) { const m = path.match(re); if (m) return { name, params: m.slice(1), query: new URLSearchParams(qs), path }; }
  return { name: "notfound", params: [], query: new URLSearchParams(qs), path };
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  const route = parseRoute();
  if (!S.me) {
    const { publicPage } = await import("./pages/auth.js");
    if (seq !== renderSeq) return;
    app.replaceChildren(await publicPage(route));
    return;
  }
  let page;
  try {
    if (route.name === "home" && can("request") && S.boot.perms.length === 1) { location.replace("#/requests"); return; }
    // What the session still has to do comes first; the profile and support stay open.
    const free = ["profile", "support", "help"].includes(route.name);
    const acc = await import("./pages/account.js");
    const gate = free ? null : S.me.pending ? acc.pendingPage : S.me.gates?.length ? acc.channelsPage : S.me.need2fa ? acc.need2faPage : null;
    const mod = gate ? null : MODULES[route.name] ? await MODULES[route.name]() : null;
    page = gate ? gate() : mod ? await mod[route.name](route) : notFound();
  } catch (e) {
    console.error(e);
    page = h("div", { class: "page" }, h("div", { class: "note bad" }, icon("alert"), errText(e)));
  }
  if (seq !== renderSeq) return;
  const accountBar = (await import("./pages/account.js")).verifyBar();
  const shell = h("div", { class: "shell", onclick: (e) => { if (e.target === e.currentTarget) toggleNav(false); } }, sidebar(route), h("div", { class: "main" },
    mode.local ? demoBar() : null,
    orgBar(),
    accountBar,
    topbar(), page), tabbar(route));
  app.replaceChildren(shell);
  if (!route.query.has("keep")) window.scrollTo(0, 0);
}
export const rerender = () => (ORG ? render() : import("./platform.js").then((m) => m.rerender()));
const notFound = () => h("div", { class: "page" }, h("div", { class: "empty" }, icon("alert"), h("b", {}, t("ui.notFound")), h("a", { class: "btn", href: "#/" }, t("nav.home"))));

function demoBar() {
  return h("div", { class: "demo-bar" }, icon("eye", "sm"), h("span", { class: "hide-sm" }, t("demo.bar")), h("b", { class: "only-sm" }, t("demo.short")),
    h("button", { type: "button", onclick: async () => {
      const { resetDemo } = await import("./api.js");
      await resetDemo(); leaveDemo(); location.hash = "#/"; location.reload();
    } }, t("demo.reset")),
    h("button", { type: "button", onclick: signOut }, t("demo.switch")));
}

export async function refreshCounts() {
  try {
    if (S.me.pending || S.me.gates?.length || S.me.need2fa) return;
    const d = await api("GET", "books/dashboard");
    counts.ops = d.incoming.length + (can("dispose_approve") ? d.approvals.length : 0);
    if (can("request")) {
      const q = await api("GET", `books/requests?open=1&${can("request_manage") ? "status=new" : "mine=1"}&limit=1`);
      counts.requests = q.total;
    }

  } catch { /* the badge is optional */ }
}

/**
 * Phone layout of tables: each row becomes a card (app.css, "stack"). The cells get their column names here, as
 * rows are drawn: the main cell (name, photo), the first state badge and the check box go to the top line,
 * the rest become "label: value" lines (a strip of columns when they are all figures); empty cells ("—") are left out. Tables of diffs, matrices and
 * tables marked .keep keep their columns and scroll.
 */
function stackTables() {
  for (const tb of app.querySelectorAll("table.t:not(.diff):not(.matrix):not(.keep)")) {
    const rows = tb.querySelectorAll("tbody > tr:not([data-st])");
    if (!rows.length) continue;
    const heads = [...tb.querySelectorAll("thead th")].map((th) => th.textContent.trim());
    tb.classList.add("stack");
    for (const tr of rows) {
      tr.dataset.st = "1";
      let main = false, badge = false;
      [...tr.children].forEach((td, i) => {
        const txt = td.textContent.trim();
        if (td.colSpan > 1) td.classList.add("c-full");
        else if (td.classList.contains("chk") || (td.querySelector("input[type=checkbox]") && !txt)) { td.classList.add("c-chk"); tr.classList.add("has-chk"); }
        else if (!main) { td.classList.add("c-main"); main = true; }
        else if (!badge && td.children.length === 1 && td.firstElementChild.classList.contains("badge") && txt) { td.classList.add("c-badge"); badge = true; }
        else if ((!txt || txt === "—") && !td.querySelector("button, a, input, select")) td.classList.add("c-none");
        else if (!txt) td.classList.add("c-act");
        else { td.classList.add("c-kv"); if (heads[i]) td.dataset.label = heads[i]; }
      });
      // Rows of figures (sites by state, report lines) read better as a strip of small columns.
      const kv = tr.querySelectorAll(".c-kv");
      if (kv.length >= 3 && [...kv].every((td) => td.classList.contains("num") || /^[\d\s.,%₾$€₽−-]+$/.test(td.textContent.trim()))) tr.classList.add("figs");
    }
  }
}
let stackQueued = false;
new MutationObserver(() => { if (!stackQueued) { stackQueued = true; requestAnimationFrame(() => { stackQueued = false; stackTables(); }); } }).observe(app, { childList: true, subtree: true });

/**
 * What the platform says about this organization: support looking in, the trial, an unpaid or read-only state,
 * limits of the plan close to the end.
 */
function orgBar() {
  const o = S.me?.org;
  if (!o) return null;
  const days = (t) => Math.max(0, Math.ceil((t - Date.now()) / 86400e3));
  const owner = S.me.user.owner;
  const pay = owner ? h("a", { href: "/#/" }, t("org.manage")) : null;
  const bars = [];
  if (S.me.user.support) bars.push(h("div", { class: "ro-bar info-bar" }, icon("shield", "sm"), " ", t("org.supportSession", { until: new Date(o.supportUntil).toLocaleString() })));
  if (o.status === "trial" && o.trialEnds) bars.push(h("div", { class: "ro-bar info-bar" }, t("org.trial", { days: days(o.trialEnds) }), " ", pay));
  if (o.status === "past_due") bars.push(h("div", { class: "ro-bar" }, t("org.pastDue"), " ", pay));
  if (o.status === "readonly") bars.push(h("div", { class: "ro-bar" }, t("org.readonly"), " ", pay));
  if (o.status === "suspended") bars.push(h("div", { class: "ro-bar bad-bar" }, t("org.suspended"), " ", pay));
  const near = Object.entries(o.limits ?? {}).filter(([k, lim]) => lim !== null && lim !== undefined && lim > 0 && (o.usage?.[k] ?? 0) / lim >= 0.8);
  if (near.length && S.me.user.kind === "admin") bars.push(h("div", { class: "ro-bar" }, t("org.near", { list: near.map(([k, lim]) => `${t(`lim.${k}`)} ${o.usage[k]}/${lim}`).join(", ") }), " ", pay));
  return bars.length ? h("div", {}, bars) : null;
}

async function start() {
  if (!ORG) { (await import("./platform.js")).start(); return; }
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("/sw.js").catch(() => {});
  import("./offline.js").then((m) => m.flush()).catch(() => {});
  S.cfg = await loadConfig();
  fetch("/api/rates").then((r) => r.json()).then((r) => { rates.gel = r.gel; rates.date = r.date; }).catch(() => {});
  try {
    S.me = await api("GET", "auth/me");
    await loadBoot();
    await refreshCounts();
  } catch (e) {
    if (e.status !== 401) toast(errText(e), true);
    S.me = null;
  }
  addEventListener("hashchange", () => { document.querySelector(".shell")?.classList.remove("nav-open"); render(); });
  render();
}
start();
