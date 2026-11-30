// Reports: equipment by site and class, the cost of owning (purchase, repairs, maintenance, days out of work),
// repair requests against their due times, disposals by reason. Each one as a table and as XLSX.
import { h, icon, select, fmtNum, isoDate, empty } from "../ui.js";
import { t, L } from "../i18n.js";
import { books } from "../api.js";
import { S, can, siteName, mdlName, clsPath, reasonName } from "../state.js";
import { STATES, ACTIVE, PRIORITIES } from "/shared/model.js";
import { lifeYearsOf, bookValue } from "/shared/accounting.js";
import { writeXlsx, download } from "../xlsx.js";

const DAY = 86400000;
const TABS = ["fleet", "costs", "requests", "disposals"];
const money = (m) => (m ? (m / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const bag = (o) => Object.entries(o ?? {}).map(([c, m]) => `${money(m)} ${c}`).join(" + ") || "—";

export async function reports(route) {
  if (!can("export")) return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.forbidden")));
  const q = route.query;
  const tab = TABS.includes(q.get("tab")) ? q.get("tab") : "fleet";
  const now = new Date();
  const from = q.get("from") ? Date.parse(q.get("from")) : Date.UTC(now.getUTCFullYear(), 0, 1);
  const to = q.get("to") ? Date.parse(q.get("to")) + DAY : Date.now() + 1;
  const nav = (patch) => { const n = new URLSearchParams(q); for (const [k, v] of Object.entries(patch)) if (v) n.set(k, v); else n.delete(k); location.hash = `#/reports?${n}`; };
  const period = tab === "fleet" ? null : h("div", { class: "row" },
    h("label", { class: "row nowrap small" }, t("acc.from"), h("input", { type: "date", value: isoDate(from), onchange: (e) => nav({ from: e.target.value }) })),
    h("label", { class: "row nowrap small" }, t("acc.to"), h("input", { type: "date", value: isoDate(to - DAY), onchange: (e) => nav({ to: e.target.value }) })));
  const body = await ({ fleet, costs, requests: reqs, disposals })[tab]({ q, nav, from, to });
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("rep.title")), h("p", { class: "sub" }, t(`rep.${tab}.d`))),
      h("div", { class: "actions" }, h("button", { class: "btn", onclick: body.xlsx }, icon("download", "sm"), "XLSX"))),
    h("div", { class: "seg", style: "flex-wrap:wrap" }, TABS.map((k) => h("a", { class: k === tab ? "on" : "", href: `#/reports?tab=${k}` }, t(`rep.${k}`)))),
    period, body.el);
}

const table = (head, rows, right = []) => h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t small" },
  h("thead", {}, h("tr", {}, head.map((x, i) => h("th", { class: right.includes(i) ? "right" : "" }, x)))),
  h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c, i) => h("td", { class: right.includes(i) ? "right num" : "" }, c ?? ""))))))));

async function fleet({ q, nav }) {
  const by = q.get("by") === "class" ? "class" : "site";
  const { items } = await books("GET", "units?limit=50000");
  const set = S.boot.settings;
  const groups = new Map();
  for (const u of items) {
    const key = by === "site" ? u.siteId : (S.ix.byId.get(u.classId) ? topClass(u.classId) : u.classId);
    const g = groups.get(key) ?? { key, n: 0, st: {}, cost: {}, book: {} };
    g.n++; g.st[u.state] = (g.st[u.state] ?? 0) + 1;
    const v = bookValue(u, lifeYearsOf(S.boot.classes, S.maps.mdl.get(u.modelId), set, S.ix), set);
    if (v) { g.cost[v.cur] = (g.cost[v.cur] ?? 0) + v.cost; g.book[v.cur] = (g.book[v.cur] ?? 0) + v.book; }
    groups.set(key, g);
  }
  const name = (k) => (by === "site" ? siteName(k) : L(S.maps.cls.get(k)?.name));
  const list = [...groups.values()].sort((a, b) => b.n - a.n);
  const states = STATES.filter((s) => s !== "disposed");
  const head = [by === "site" ? t("unit.site") : t("unit.class"), t("acc.count"), ...states.map((s) => t(`state.${s}`)), t("acc.cost"), t("acc.book")];
  return {
    el: h("div", { class: "stack" },
      h("div", { class: "seg" }, ["site", "class"].map((x) => h("button", { class: x === by ? "on" : "", onclick: () => nav({ by: x }) }, t(`rep.by.${x}`)))),
      list.length ? table(head, list.map((g) => [name(g.key), fmtNum(g.n), ...states.map((s) => (g.st[s] ? fmtNum(g.st[s]) : "")), bag(g.cost), bag(g.book)]), [1, 2, 3, 4, 5, 6, 7]) : empty("box", t("units.empty"), "")),
    xlsx: () => download(writeXlsx([{ name: t("rep.fleet"), rows: [[...head.slice(0, -2), t("acc.currency"), t("acc.cost"), t("acc.book")], ...list.flatMap((g) => {
      const curs = Object.keys(g.cost).length ? Object.keys(g.cost) : [""];
      return curs.map((c) => [name(g.key), g.n, ...states.map((s) => g.st[s] ?? 0), c, c ? { v: g.cost[c] / 100 } : "", c ? { v: g.book[c] / 100 } : ""]);
    })], widths: [30, 10, ...states.map(() => 12), 8, 14, 14] }]), `fleet-by-${by}-${isoDate(Date.now())}.xlsx`),
  };
}
const topClass = (id) => { let c = S.ix.byId.get(id); while (c?.parent) c = S.ix.byId.get(c.parent); return c?.id ?? id; };

async function costs({ q, nav, from, to }) {
  const by = q.get("by") === "unit" ? "unit" : "model";
  const [{ rows }, { items }] = await Promise.all([books("GET", `reports/costs?from=${from}&to=${to}`), books("GET", "units?all=1&limit=50000")]);
  const units = new Map(items.map((u) => [u.id, u]));
  const add = (a, b) => { for (const [c, m] of Object.entries(b ?? {})) a[c] = (a[c] ?? 0) + m; return a; };
  const groups = new Map();
  for (const r of rows) {
    const u = units.get(r.unitId);
    if (!u) continue;
    const key = by === "model" ? u.modelId : u.id;
    const g = groups.get(key) ?? { key, units: new Set(), repairs: 0, services: 0, repairCost: {}, serviceCost: {}, partsCost: {}, downDays: 0, purchase: {} };
    g.units.add(u.id); g.repairs += r.repairs; g.services += r.services; add(g.repairCost, r.repairCost); add(g.serviceCost, r.serviceCost); add(g.partsCost, r.partsCost); g.downDays += r.downDays;
    groups.set(key, g);
  }
  for (const g of groups.values()) for (const id of g.units) { const u = units.get(id); if (u?.cost) add(g.purchase, { [u.cost.cur]: u.cost.minor }); }
  const list = [...groups.values()].sort((a, b) => b.repairs - a.repairs || b.downDays - a.downDays);
  const label = (g) => (by === "model" ? mdlName(g.key) : `${units.get(g.key)?.invNo} · ${mdlName(units.get(g.key)?.modelId)}`);
  const total = (g) => add(add(add(add({}, g.purchase), g.repairCost), g.serviceCost), g.partsCost);
  const head = [by === "model" ? t("unit.model") : t("unit.equipment"), t("rep.units"), t("rep.repairs"), t("rep.downDays"), t("rep.purchase"), t("rep.repairCost"), t("rep.serviceCost"), t("rep.partsCost"), t("rep.tco")];
  return {
    el: h("div", { class: "stack" },
      h("div", { class: "seg" }, ["model", "unit"].map((x) => h("button", { class: x === by ? "on" : "", onclick: () => nav({ by: x }) }, t(`rep.by.${x}`)))),
      h("p", { class: "tiny faint" }, t("rep.costsHint")),
      list.length ? table(head, list.map((g) => [label(g), fmtNum(g.units.size), fmtNum(g.repairs), fmtNum(Math.round(g.downDays)), bag(g.purchase), bag(g.repairCost), bag(g.serviceCost), bag(g.partsCost), h("b", {}, bag(total(g)))]), [1, 2, 3, 4, 5, 6, 7, 8])
        : empty("wrench", t("rep.noCosts"), t("rep.noCostsText"))),
    xlsx: () => download(writeXlsx([{ name: t("rep.costs"), rows: [[head[0], head[1], head[2], head[3], t("acc.currency"), head[4], head[5], head[6], head[7], head[8]], ...list.flatMap((g) => {
      const tot = total(g);
      return (Object.keys(tot).length ? Object.keys(tot) : [""]).map((c) => [label(g), g.units.size, g.repairs, Math.round(g.downDays), c, ...[g.purchase, g.repairCost, g.serviceCost, g.partsCost, tot].map((b) => (b[c] ? { v: b[c] / 100 } : ""))]);
    })], widths: [34, 8, 8, 10, 8, 14, 14, 14, 14, 14] }]), `costs-${isoDate(from)}-${isoDate(to - DAY)}.xlsx`),
  };
}

async function reqs({ from, to }) {
  if (!can("request")) return { el: h("div", { class: "note" }, t("err.forbidden")), xlsx: () => {} };
  const { items } = await books("GET", "requests?all=1&limit=5000");
  const list = items.filter((r) => r.createdAt >= from && r.createdAt < to);
  const groups = new Map();
  for (const r of list) {
    const g = groups.get(r.siteId) ?? { siteId: r.siteId, n: 0, open: 0, done: 0, late: 0, hours: 0, closed: 0, byP: {} };
    g.n++; g.byP[r.priority] = (g.byP[r.priority] ?? 0) + 1;
    if (["done", "cancelled"].includes(r.status)) { g.done++; if (r.status === "done" && r.closedAt) { g.hours += (r.closedAt - r.createdAt) / 3600e3; g.closed++; } } else g.open++;
    const end = r.closedAt ?? Date.now();
    if (r.dueAt && end > r.dueAt && r.status !== "cancelled") g.late++;
    groups.set(r.siteId, g);
  }
  const rows = [...groups.values()].sort((a, b) => b.n - a.n);
  const head = [t("unit.site"), t("rep.reqTotal"), t("rq.open"), t("rep.reqDone"), t("rep.reqLate"), t("rep.reqAvg"), ...PRIORITIES.map((p) => t(`rq.p.${p}`))];
  const avg = (g) => (g.closed ? Math.round(g.hours / g.closed) : null);
  return {
    el: rows.length ? table(head, rows.map((g) => [siteName(g.siteId), fmtNum(g.n), fmtNum(g.open), fmtNum(g.done), h("span", { style: g.late ? "color:var(--bad)" : "" }, `${fmtNum(g.late)} (${Math.round((g.late / g.n) * 100)}%)`), avg(g) != null ? t("rep.hours", { n: avg(g) }) : "—", ...PRIORITIES.map((p) => (g.byP[p] ? fmtNum(g.byP[p]) : ""))]), [1, 2, 3, 4, 5, 6, 7, 8, 9])
      : empty("wrench", t("rq.none"), ""),
    xlsx: () => download(writeXlsx([
      { name: t("rep.requests"), rows: [head, ...rows.map((g) => [siteName(g.siteId), g.n, g.open, g.done, g.late, avg(g) ?? "", ...PRIORITIES.map((p) => g.byP[p] ?? 0)])], widths: [30, 10, 10, 10, 10, 14, 10, 10, 10, 10] },
      { name: t("rq.title"), rows: [["№", t("rq.what"), t("unit.site"), t("rq.priority"), t("ui.status"), t("rq.created"), t("rq.due"), t("rq.closed")], ...list.map((r) => [r.no, r.title, siteName(r.siteId), t(`rq.p.${r.priority}`), t(`rq.st.${r.status}`), new Date(r.createdAt), r.dueAt ? new Date(r.dueAt) : "", r.closedAt ? new Date(r.closedAt) : ""])], widths: [14, 40, 24, 12, 14, 14, 14, 14] },
    ]), `requests-${isoDate(from)}-${isoDate(to - DAY)}.xlsx`),
  };
}

async function disposals({ from, to }) {
  const { items } = await books("GET", `ops?kind=dispose&from=${from}&to=${to}&limit=2000`);
  const full = await Promise.all(items.filter((o) => o.status === "done").map((o) => books("GET", `ops/${o.id}`)));
  const byReason = new Map();
  for (const o of full) {
    const g = byReason.get(o.reason) ?? { reason: o.reason, ops: 0, units: 0, cost: {} };
    g.ops++; g.units += o.units?.length ?? 0;
    for (const u of o.units ?? []) if (u.cost?.minor) g.cost[u.cost.cur] = (g.cost[u.cost.cur] ?? 0) + u.cost.minor;
    byReason.set(o.reason, g);
  }
  const rows = [...byReason.values()].sort((a, b) => b.units - a.units);
  const head = [t("op.reason"), t("rep.acts"), t("acc.count"), t("acc.cost")];
  return {
    el: rows.length ? table(head, rows.map((g) => [reasonName("dispose", g.reason), fmtNum(g.ops), fmtNum(g.units), bag(g.cost)]), [1, 2, 3]) : empty("trash", t("rep.noDisposals"), ""),
    xlsx: () => download(writeXlsx([{ name: t("rep.disposals"), rows: [[t("acc.date"), "№", t("op.reason"), t("unit.invNo"), t("unit.model"), t("acc.cost"), t("acc.currency")], ...full.flatMap((o) => (o.units ?? []).map((u) => [new Date(o.decision?.at ?? o.at), o.no, reasonName("dispose", o.reason), u.invNo, L(u.model), u.cost ? { v: u.cost.minor / 100 } : "", u.cost?.cur ?? ""]))], widths: [12, 12, 30, 16, 30, 14, 8] }]), `disposals-${isoDate(from)}-${isoDate(to - DAY)}.xlsx`),
  };
}
void ACTIVE; void clsPath;
