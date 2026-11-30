// For the accountant: the register of fixed assets on a date (cost, useful life, depreciation, book value,
// responsible person) and the movements of a period, on screen and as XLSX.
import { h, icon, select, fmtDate, isoDate, fmtNum, empty } from "../ui.js";
import { t, L } from "../i18n.js";
import { books } from "../api.js";
import { S, can, siteOptions, classOptions, siteName, mdlName, clsPath, empName, reasonName } from "../state.js";
import { lifeYearsOf, bookValue } from "/shared/accounting.js";
import { subtree } from "/shared/tree.js";
import { writeXlsx, download } from "../xlsx.js";

const money = (m, cur) => (m == null ? "" : `${(m / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur ?? ""}`);
const DAY = 86400000;

/** The person who answers for a unit: its holder, else the responsible person of its site. */
export const responsibleOf = (u) => (u.holderId ? empName(u.holderId) : empName(S.maps.site.get(u.siteId)?.responsibleId));

export async function accounting(route) {
  if (!can("export")) return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.forbidden")));
  const q = route.query;
  const tab = q.get("tab") === "moves" ? "moves" : "register";
  const nav = (patch) => { const n = new URLSearchParams(q); for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); } location.hash = `#/accounting?${n}`; };
  const head = h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("acc.title")), h("p", { class: "sub" }, t("acc.sub"))));
  const tabs = h("div", { class: "seg" }, h("a", { class: tab === "register" ? "on" : "", href: "#/accounting" }, t("acc.register")), h("a", { class: tab === "moves" ? "on" : "", href: "#/accounting?tab=moves" }, t("acc.moves")));
  return h("div", { class: "page" }, head, tabs, tab === "register" ? await register(q, nav) : await moves(q, nav));
}

async function register(q, nav) {
  const at = q.get("at") ? Date.parse(q.get("at")) + DAY - 1 : Date.now();
  const siteF = q.get("site") ?? "", clsF = q.get("class") ?? "";
  const { items } = await books("GET", "units?all=1&limit=50000");
  const set = S.boot.settings;
  const clsSet = clsF ? subtree(S.boot.classes, clsF, S.ix) : null;
  const rows = items.filter((u) => (u.acquiredAt ?? u.createdAt) <= at && !(u.state === "disposed" && u.disposedAt && u.disposedAt <= at))
    .filter((u) => (!siteF || u.siteId === siteF) && (!clsSet || clsSet.has(u.classId)))
    .map((u) => {
      const m = S.maps.mdl.get(u.modelId);
      const life = lifeYearsOf(S.boot.classes, m, set, S.ix);
      return { u, m, life, v: bookValue(u, life, set, at) };
    }).sort((a, b) => a.u.invNo.localeCompare(b.u.invNo, undefined, { numeric: true }));
  const totals = {};
  for (const r of rows) if (r.v) { const x = (totals[r.v.cur] ??= { cost: 0, acc: 0, book: 0 }); x.cost += r.v.cost; x.acc += r.v.accumulated; x.book += r.v.book; }
  const dateIn = h("input", { type: "date", value: isoDate(at), onchange: (e) => nav({ at: e.target.value }) });
  const siteSel = select("site", [["", t("units.allSites")], ...siteOptions()], siteF, { onchange: (e) => nav({ site: e.target.value }) });
  const clsSel = select("class", classOptions({ empty: t("units.allClasses") }), clsF, { onchange: (e) => nav({ class: e.target.value }) });
  const xlsx = () => {
    const head = [t("unit.invNo"), t("unit.model"), t("unit.class"), t("unit.site"), t("acc.responsible"), "S/N", t("unit.acquired"), t("acc.cost"), t("acc.currency"), t("acc.life"), t("acc.monthly"), t("acc.accumulated"), t("acc.book"), t("acc.state")];
    const body = rows.map(({ u, m, life, v }) => [u.invNo, L(m?.name), clsPath(u.classId), siteName(u.siteId), responsibleOf(u), u.serial ?? "", u.acquiredAt ? new Date(u.acquiredAt) : "", v ? { v: v.cost / 100 } : "", v?.cur ?? "", life, v ? { v: v.monthly / 100 } : "", v ? { v: v.accumulated / 100 } : "", v ? { v: v.book / 100 } : "", t(`state.${u.state}`)]);
    const bySite = new Map();
    for (const r of rows) if (r.v) { const k = `${r.u.siteId}|${r.v.cur}`; const x = bySite.get(k) ?? { site: siteName(r.u.siteId), cur: r.v.cur, n: 0, cost: 0, book: 0 }; x.n++; x.cost += r.v.cost; x.book += r.v.book; bySite.set(k, x); }
    download(writeXlsx([
      { name: t("acc.register"), rows: [head, ...body], widths: [16, 30, 30, 22, 22, 16, 12, 14, 8, 8, 12, 14, 14, 14] },
      { name: t("acc.bySite"), rows: [[t("unit.site"), t("acc.currency"), t("acc.count"), t("acc.cost"), t("acc.book")], ...[...bySite.values()].map((x) => [x.site, x.cur, x.n, { v: x.cost / 100 }, { v: x.book / 100 }])], widths: [30, 10, 10, 16, 16] },
    ]), `fixed-assets-${isoDate(at)}.xlsx`);
  };
  return h("div", { class: "stack" },
    h("div", { class: "row" }, h("label", { class: "row nowrap small" }, t("acc.at"), dateIn), siteSel, clsSel, h("span", { class: "grow" }),
      h("button", { class: "btn", onclick: xlsx, disabled: !rows.length }, icon("download", "sm"), "XLSX")),
    h("div", { class: "kpis" }, Object.entries(totals).map(([cur, x]) => h("div", { class: "kpi" }, h("span", { class: "k" }, `${t("acc.book")} · ${cur}`), h("span", { class: "v" }, money(x.book, cur)), h("span", { class: "tiny faint" }, `${t("acc.cost")}: ${money(x.cost, cur)}`))),
      h("div", { class: "kpi" }, h("span", { class: "k" }, t("acc.count")), h("span", { class: "v" }, fmtNum(rows.length)))),
    h("p", { class: "tiny faint" }, t("acc.method", { life: set.depreciation.lifeYears, salvage: set.depreciation.salvagePct })),
    rows.length ? h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t small" },
      h("thead", {}, h("tr", {}, [t("unit.invNo"), t("unit.model"), t("unit.site"), t("acc.responsible"), t("unit.acquired"), t("acc.cost"), t("acc.life"), t("acc.accumulated"), t("acc.book")].map((x, i) => h("th", { class: i >= 5 ? "right" : "" }, x)))),
      h("tbody", {}, rows.slice(0, 1000).map(({ u, life, v }) => h("tr", { class: "link", onclick: () => { location.hash = `#/units/${u.id}`; } },
        h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", {}, mdlName(u.modelId)), h("td", { class: "muted" }, siteName(u.siteId)), h("td", {}, responsibleOf(u) || h("span", { class: "faint" }, "—")),
        h("td", { class: "nowrap" }, fmtDate(u.acquiredAt)), h("td", { class: "right num" }, v ? money(v.cost, v.cur) : "—"), h("td", { class: "right" }, life),
        h("td", { class: "right num" }, v ? money(v.accumulated, v.cur) : "—"), h("td", { class: "right num strong" }, v ? money(v.book, v.cur) : "—"))))))) : empty("receipt", t("acc.empty"), t("acc.emptyText")),
    rows.length > 1000 ? h("p", { class: "tiny faint" }, t("acc.more")) : null);
}

async function moves(q, nav) {
  const now = new Date();
  const from = q.get("from") ? Date.parse(q.get("from")) : Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const to = q.get("to") ? Date.parse(q.get("to")) + DAY : Date.now() + 1;
  const siteF = q.get("site") ?? "";
  const { rows } = await books("GET", `reports/movements?from=${from}&to=${to}${siteF ? `&site=${siteF}` : ""}`);
  const kindName = (r) => (r.kind === "audit" ? t(r.result === "missing" ? "acc.auditMissing" : "acc.auditFound") : t(`op.${r.kind}`));
  const resultName = (r) => (r.kind === "transfer" ? t(`acc.res.${r.result}`) : r.kind === "dispose" ? t(`opst.${r.status}`) : "");
  const xlsx = () => {
    const head = [t("acc.date"), "№", t("acc.kind"), t("unit.invNo"), t("unit.model"), "S/N", t("acc.from"), t("acc.to"), t("acc.cost"), t("acc.currency"), t("op.reason"), t("op.docNo"), t("acc.result"), t("op.by")];
    download(writeXlsx([{ name: t("acc.moves"), rows: [head, ...rows.map((r) => [new Date(r.at), r.no, kindName(r), r.invNo, L(r.model), r.serial ?? "", r.fromSiteId ? siteName(r.fromSiteId) : "", r.toSiteId ? siteName(r.toSiteId) : "", r.cost ? { v: r.cost.minor / 100 } : "", r.cost?.cur ?? "", r.reason ? reasonName(r.kind, r.reason) : "", r.docNo, resultName(r), r.by])], widths: [12, 12, 18, 16, 30, 16, 22, 22, 14, 8, 24, 14, 14, 20] }]), `movements-${isoDate(from)}-${isoDate(to - DAY)}.xlsx`);
  };
  return h("div", { class: "stack" },
    h("div", { class: "row" },
      h("label", { class: "row nowrap small" }, t("acc.from"), h("input", { type: "date", value: isoDate(from), onchange: (e) => nav({ from: e.target.value }) })),
      h("label", { class: "row nowrap small" }, t("acc.to"), h("input", { type: "date", value: isoDate(to - DAY), onchange: (e) => nav({ to: e.target.value }) })),
      select("site", [["", t("units.allSites")], ...siteOptions()], siteF, { onchange: (e) => nav({ site: e.target.value }) }),
      h("span", { class: "grow" }), h("button", { class: "btn", onclick: xlsx, disabled: !rows.length }, icon("download", "sm"), "XLSX")),
    rows.length ? h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t small" },
      h("thead", {}, h("tr", {}, [t("acc.date"), "№", t("acc.kind"), t("unit.invNo"), t("unit.model"), t("acc.from"), t("acc.to"), t("acc.cost"), t("acc.result")].map((x) => h("th", {}, x)))),
      h("tbody", {}, rows.slice(0, 2000).map((r) => h("tr", {}, h("td", { class: "nowrap" }, fmtDate(r.at)), h("td", {}, h("a", { href: `#/ops/${r.opId}` }, r.no)), h("td", {}, kindName(r)),
        h("td", {}, h("a", { href: `#/units/${r.unitId}`, class: "inv" }, r.invNo)), h("td", {}, L(r.model)), h("td", { class: "muted" }, r.fromSiteId ? siteName(r.fromSiteId) : "—"), h("td", { class: "muted" }, r.toSiteId ? siteName(r.toSiteId) : "—"),
        h("td", { class: "num" }, r.cost ? money(r.cost.minor, r.cost.cur) : ""), h("td", {}, resultName(r)))))))) : empty("receipt", t("acc.noMoves"), t("acc.noMovesText")));
}
