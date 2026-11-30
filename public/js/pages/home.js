// Home: what needs attention, totals, class tiles (pinned subclasses get their own tile, the parent counts
// the remainder), saved views, sites and recent operations. Blocks can be hidden and reordered per user.
import { h, icon, fmtNum, fmtMoney, ago, opBadge, empty, toast } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, siteName, mdlName } from "../state.js";
import { STATES, TONE } from "/shared/model.js";
import { tiles as classTiles } from "/shared/tree.js";

const BLOCKS = ["kpis", "attention", "tiles", "views", "sites", "recent"];

export async function home() {
  const d = await books("GET", "dashboard");
  const prefs = S.boot.prefs ?? {};
  let order = (prefs.blocks ?? BLOCKS.map((id) => ({ id, on: true }))).filter((b) => BLOCKS.includes(b.id));
  for (const id of BLOCKS) if (!order.some((b) => b.id === id)) order.push({ id, on: true });
  let customizing = false;

  const page = h("div", { class: "page" });
  const draw = () => {
    const blocks = order.filter((b) => customizing || b.on).map((b, i) => {
      const el = BUILD[b.id](d);
      if (!el && !customizing) return null;
      const wrap = h("div", { class: `block${b.on ? "" : " off"}` }, el ?? h("div", { class: "card muted small" }, t(`home.b.${b.id}`)));
      if (customizing) wrap.prepend(h("div", { class: "row", style: "justify-content:space-between;margin-bottom:6px" },
        h("b", { class: "small" }, t(`home.b.${b.id}`)),
        h("div", { class: "block-tools" },
          h("button", { class: "btn sm", type: "button", disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; draw(); } }, icon("up", "sm")),
          h("button", { class: "btn sm", type: "button", disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; draw(); } }, icon("down", "sm")),
          h("button", { class: "btn sm", type: "button", onclick: () => { b.on = !b.on; draw(); } }, b.on ? t("home.hide") : t("home.show")))));
      return wrap;
    });
    page.className = `page${customizing ? " customize" : ""}`;
    page.replaceChildren(
      h("div", { class: "page-head" },
        h("div", {}, h("h1", {}, greeting()), h("p", { class: "sub" }, S.me.name, " · ", tn("n.units", d.total))),
        h("div", { class: "actions" }, customizing
          ? h("button", { class: "btn primary", onclick: async () => { S.boot.prefs = await act(() => books("PUT", "prefs", { blocks: order })) ?? S.boot.prefs; customizing = false; draw(); } }, icon("check"), t("ui.done"))
          : h("button", { class: "btn hide-sm", onclick: () => { customizing = true; draw(); } }, icon("grid"), t("home.customize")))),
      ...(S.boot.sites.length === 0 ? [onboarding()] : []),
      ...blocks.filter(Boolean));
  };
  draw();
  return page;
}

function greeting() {
  const hr = new Date().getHours();
  const k = hr < 5 ? "home.hiNight" : hr < 12 ? "home.hiMorning" : hr < 18 ? "home.hiDay" : "home.hiEvening";
  return t(k, { name: S.me.user.name.split(" ")[0] });
}

function onboarding() {
  return h("a", { class: "card row nowrap start-card", href: "#/start" }, h("span", { class: "ic accent", style: "flex:none" }, icon("star")),
    h("div", { class: "grow" }, h("b", {}, t("start.title")), h("div", { class: "small muted" }, t("start.homeHint"))), icon("chevronR"));
}
export function oldOnboarding() {
  const steps = [
    [S.boot.classes.length > 0, "#/catalog", "onb.classes"],
    [S.boot.models.length > 0, "#/catalog", "onb.models"],
    [S.boot.sites.length > 0, "#/sites", "onb.sites"],
    [false, "#/ops/new/receive", "onb.receive"],
  ];
  return h("div", { class: "card" },
    h("div", { class: "card-head" }, h("div", {}, h("h2", {}, t("onb.title")), h("div", { class: "sub" }, t("onb.text")))),
    h("div", { class: "list" }, steps.map(([done, href, k], i) => h("a", { class: "list-item", href },
      h("span", { class: `ic ${done ? "good" : "accent"}` }, done ? icon("check") : String(i + 1)),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t(k)), h("div", { class: "t2" }, t(`${k}.d`))), icon("chevronR", "sm")))));
}

const kpi = (href, label, value, sub, tone, ic) => h("a", { class: `kpi ${tone ?? ""}`, href }, h("span", { class: "k" }, ic ? icon(ic, "sm") : null, label), h("span", { class: "v" }, value), sub ? h("span", { class: "s" }, sub) : null);

const BUILD = {
  kpis(d) {
    const s = d.byState;
    const value = Object.entries(d.value).map(([cur, minor]) => fmtMoney(minor, cur));
    return h("div", { class: "kpis" },
      kpi("#/units", t("home.total"), fmtNum(d.total), value.length ? value.join(" + ") : null, "accent", "box"),
      kpi("#/units?state=in_service", t("state.in_service"), fmtNum(s.in_service), null, "good", "play"),
      kpi("#/units?state=in_stock", t("state.in_stock"), fmtNum(s.in_stock), null, "info", "warehouse"),
      kpi("#/units?state=in_transit", t("state.in_transit"), fmtNum(s.in_transit), null, "accent", "truck"),
      kpi("#/units?state=under_repair", t("state.under_repair"), fmtNum(s.under_repair), null, "warn", "wrench"),
      kpi("#/units?state=missing", t("state.missing"), fmtNum(s.missing), null, s.missing ? "bad" : "", "alert"),
      kpi("#/units?state=pending_disposal", t("state.pending_disposal"), fmtNum(s.pending_disposal), null, s.pending_disposal ? "bad" : "", "trash"),
      kpi("#/units?due=service", t("home.serviceDue"), fmtNum(d.serviceDue), null, d.serviceDue ? "warn" : "", "tool"));
  },
  attention(d) {
    const items = [];
    for (const o of d.incoming) items.push(h("a", { class: "list-item", href: `#/ops/${o.id}` }, h("span", { class: "ic accent" }, icon("truck")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t("home.toAccept", { site: siteName(o.toSiteId) })), h("div", { class: "t2" }, `№ ${o.no} · ${siteName(o.siteId)} → ${siteName(o.toSiteId)} · ${tn("n.units", o.count)} · ${ago(o.at)}`)),
      can("accept") ? h("span", { class: "btn sm primary" }, t("op.accept")) : null));
    if (can("dispose_approve")) for (const o of d.approvals) items.push(h("a", { class: "list-item", href: `#/ops/${o.id}` }, h("span", { class: "ic bad" }, icon("trash")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t("home.toApprove")), h("div", { class: "t2" }, `№ ${o.no} · ${o.by.name} · ${tn("n.units", o.count)} · ${ago(o.at)}`)),
      h("span", { class: "btn sm" }, t("op.review"))));
    for (const o of d.audits) items.push(h("a", { class: "list-item", href: `#/ops/${o.id}` }, h("span", { class: "ic warn" }, icon("list")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t("home.auditOpen", { site: siteName(o.siteId) })), h("div", { class: "t2" }, `№ ${o.no} · ${ago(o.at)}`))));
    if (can("request_manage") && d.requests?.fresh) items.push(h("a", { class: "list-item", href: "#/requests?status=new" }, h("span", { class: "ic warn" }, icon("wrench")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t("home.requestsNew")), h("div", { class: "t2" }, t("home.requestsOpen", { n: d.requests.open }))), h("span", { class: "btn sm" }, t("op.review"))));
    if (can("request") && d.requests?.overdue) items.push(h("a", { class: "list-item", href: "#/requests?overdue=1" }, h("span", { class: "ic bad" }, icon("clock")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t("home.requestsLate")), h("div", { class: "t2" }, t("home.requestsLateN", { n: d.requests.overdue })))));
    if (d.serviceDue) items.push(h("a", { class: "list-item", href: "#/units?due=service" }, h("span", { class: "ic warn" }, icon("tool")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t("home.serviceOverdue")), h("div", { class: "t2" }, tn("n.units", d.serviceDue)))));
    if (d.warranty) items.push(h("a", { class: "list-item", href: "#/units?due=warranty" }, h("span", { class: "ic" }, icon("shield")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t("home.warranty")), h("div", { class: "t2" }, tn("n.units", d.warranty)))));
    if (d.byState.missing) items.push(h("a", { class: "list-item", href: "#/units?state=missing" }, h("span", { class: "ic bad" }, icon("alert")),
      h("span", { class: "grow" }, h("div", { class: "t1" }, t("home.missing")), h("div", { class: "t2" }, tn("n.units", d.byState.missing)))));
    return h("div", { class: "card" }, h("div", { class: "card-head" }, h("h2", {}, t("home.b.attention")), items.length ? h("span", { class: "badge warn" }, items.length) : null),
      items.length ? h("div", { class: "list" }, items) : h("div", { class: "row muted small" }, icon("check", "sm"), t("home.allClear")));
  },
  tiles(d) {
    if (!S.boot.classes.length) return null;
    const list = classTiles(S.boot.classes);
    const tiles = list.map(({ cls, ids, remainder, rest }) => {
      const c = { total: 0 };
      for (const id of ids) { const x = d.byClass[id]; if (!x) continue; for (const [k, v] of Object.entries(x)) c[k] = (c[k] ?? 0) + v; }
      if (remainder && !c.total && !cls.pinned) return null;
      const pinnedKids = list.filter((x) => x.cls.parent && x.cls.id !== cls.id && isDesc(x.cls.id, cls.id)).map((x) => x.cls.id);
      const href = `#/units?class=${cls.id}${remainder ? `&ex=${pinnedKids.join(",")}` : ""}`;
      const states = STATES.filter((s) => s !== "disposed" && c[s]);
      return h("a", { class: `tile${cls.pinned ? " pinned" : ""}`, href },
        h("div", { class: "name" }, h("span", { class: "ic" }, icon(cls.icon || "box", "sm")), h("span", { class: "grow ellipsis" }, L(cls.name))),
        h("div", { class: "row", style: "justify-content:space-between;align-items:flex-end" }, h("span", { class: "big" }, fmtNum(c.total)),
          remainder ? h("span", { class: "tag" }, t("home.remainder")) : null),
        h("div", { class: "stack-bar" }, states.map((s) => h("i", { class: `c-${s}`, style: `flex:${c[s]}`, title: `${t(`state.${s}`)}: ${c[s]}` }))),
        remainder && rest.length ? h("div", { class: "rest ellipsis" }, rest.map((r) => L(r.name)).join(", ")) : null,
        can("catalog") && cls.parent ? h("button", { class: "icon-btn pin", type: "button", title: t("home.unpin"), onclick: async (e) => {
          e.preventDefault(); e.stopPropagation();
          await act(() => books("PATCH", `classes/${cls.id}`, { pinned: false }));
          cls.pinned = false; go("#/");
        } }, icon("x", "sm")) : null);
    }).filter(Boolean);
    return h("div", { class: "stack tight" },
      h("div", { class: "row", style: "justify-content:space-between" }, h("h2", {}, t("home.b.tiles")),
        h("div", { class: "legend" }, STATES.filter((s) => s !== "disposed").map((s) => h("span", { class: `c-${s}` }, h("i"), t(`state.${s}`))))),
      tiles.length ? h("div", { class: "tiles" }, tiles) : h("div", { class: "card" }, empty("box", t("home.noUnits"), t("home.noUnitsText"))),
      h("p", { class: "tiny faint" }, t("home.pinHint")));
  },
  views() {
    const views = S.boot.prefs?.views ?? [];
    if (!views.length) return null;
    return h("div", { class: "stack tight" }, h("h2", {}, t("home.b.views")),
      h("div", { class: "chips" }, views.map((v) => h("a", { class: "chip", href: `#/units?${v.q}` }, icon("star", "sm"), v.name,
        h("button", { type: "button", class: "icon-btn", style: "width:20px;height:20px", title: t("ui.remove"), onclick: async (e) => {
          e.preventDefault(); e.stopPropagation();
          S.boot.prefs = await act(() => books("PUT", "prefs", { views: views.filter((x) => x.id !== v.id) })) ?? S.boot.prefs;
          toast(t("ui.removed")); go("#/");
        } }, icon("x", "sm"))))));
  },
  sites(d) {
    if (!S.boot.sites.length) return null;
    const rows = S.boot.sites.filter((s) => !s.archived).map((s) => ({ s, c: d.bySite[s.id] ?? { total: 0 } })).sort((a, b) => b.c.total - a.c.total).slice(0, 8);
    return h("div", { class: "card flush" }, h("div", { class: "card-head" }, h("h2", {}, t("home.b.sites")), h("a", { class: "small", href: "#/sites" }, t("ui.all"))),
      h("div", { class: "table-wrap" }, h("table", { class: "t" },
        h("thead", {}, h("tr", {}, h("th", {}, t("site.name")), h("th", { class: "right" }, t("state.in_service")), h("th", { class: "right" }, t("state.in_stock")), h("th", { class: "right" }, t("state.under_repair")), h("th", { class: "right" }, t("home.total")))),
        h("tbody", {}, rows.map(({ s, c }) => h("tr", { class: "link", onclick: () => go(`#/sites/${s.id}`) },
          h("td", {}, h("div", { class: "cell-main" }, h("span", { class: `thumb k-${s.kind}`, style: "color:var(--c)" }, icon(s.kind)), h("span", {}, h("div", { class: "t1" }, L(s.name)), h("div", { class: "t2" }, [s.code, s.city].filter(Boolean).join(" · "))))),
          h("td", { class: "right num" }, fmtNum(c.in_service ?? 0)), h("td", { class: "right num" }, fmtNum(c.in_stock ?? 0)),
          h("td", { class: "right num" }, fmtNum(c.under_repair ?? 0)), h("td", { class: "right num strong" }, fmtNum(c.total))))))));
  },
  recent(d) {
    return h("div", { class: "card" }, h("div", { class: "card-head" }, h("h2", {}, t("home.b.recent")), h("a", { class: "small", href: "#/ops" }, t("ui.all"))),
      d.recent.length ? h("div", { class: "timeline" }, d.recent.map(opLine)) : h("p", { class: "muted small" }, t("home.noOps")));
  },
};

const isDesc = (id, anc) => { let c = S.maps.cls.get(id); while (c) { if (c.parent === anc) return true; c = S.maps.cls.get(c.parent); } return false; };

export function opLine(o) {
  const OPI = { receive: "inbox", transfer: "truck", assign: "user", commission: "play", reserve: "pause", repair: "wrench", repair_done: "wrench", service: "tool", dispose: "trash", audit: "list" };
  const first = o.first ? `${o.first.invNo} · ${L(o.first.model) || mdlName(o.first.modelId)}` : "";
  const where = o.kind === "transfer" ? `${siteName(o.siteId)} → ${siteName(o.toSiteId)}` : siteName(o.siteId);
  return h("a", { class: "tl", href: `#/ops/${o.id}` }, h("span", { class: "ic" }, icon(OPI[o.kind] ?? "list", "sm")),
    h("div", {}, h("div", { class: "row", style: "gap:8px" }, h("span", { class: "t1" }, t(`op.${o.kind}`)), o.status !== "done" ? opBadge(o.status) : null),
      h("div", { class: "t2" }, [`№ ${o.no}`, where, o.count > 1 ? `${first} +${o.count - 1}` : first, o.by?.name, ago(o.at)].filter(Boolean).join(" · "))));
}
void TONE;
