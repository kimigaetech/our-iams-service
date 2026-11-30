// The change log: who changed what in the reference data, units, members and settings, with old and new values.
import { h, icon, fmtDate, select, empty } from "../ui.js";
import { t, L } from "../i18n.js";
import { books } from "../api.js";
import { S } from "../state.js";

const COLLS = ["units", "models", "classes", "sites", "rooms", "employees", "members", "settings", "contractors", "assets", "requests"];

const val = (v) => {
  if (v == null || v === "") return h("span", { class: "faint" }, "—");
  if (typeof v === "boolean") return t(v ? "ui.yes" : "ui.no");
  if (typeof v === "object" && !Array.isArray(v) && ["ka", "en", "ru"].some((k) => k in v)) return L(v);
  if (typeof v === "object" && "minor" in v) return `${(v.minor / 100).toFixed(2)} ${v.cur ?? ""}`;
  if (typeof v === "number" && v > 1e12) return fmtDate(v);
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 120)}…` : s;
};
const fieldName = (coll, k) => { const key = `chg.f.${k}`; const s = t(key); return s === key ? k : s; };
const docLink = (c) => ({ units: `#/units/${c.docId}`, models: `#/models/${c.docId}`, sites: `#/sites/${c.docId}`, employees: `#/people/${c.docId}`, requests: `#/requests/${c.docId}`, assets: `#/it/${c.docId}` })[c.coll] ?? null;

export function changeRows(items, { showDoc = true } = {}) {
  if (!items.length) return empty("clock", t("chg.none"), t("chg.noneText"));
  return h("div", { class: "timeline" }, items.map((c) => h("div", { class: "tl-item" },
    h("div", { class: "tl-head" }, h("b", {}, c.by?.name ?? "—"), " ", h("span", { class: "muted" }, t(`chg.act.${c.act}`)), " ",
      showDoc ? h("span", {}, t(`chg.coll.${c.coll}`), " ", docLink(c) && c.act !== "delete" ? h("a", { href: docLink(c) }, L(c.label) || c.label || "") : h("b", {}, L(c.label) || c.label || "")) : null,
      h("span", { class: "tiny faint", style: "margin-left:auto" }, fmtDate(c.at, true))),
    c.diff ? h("table", { class: "t diff small" }, h("tbody", {}, Object.entries(c.diff).map(([k, [a, b]]) => h("tr", {}, h("td", { class: "muted" }, fieldName(c.coll, k)), h("td", { class: "old" }, val(a)), h("td", {}, icon("arrowR", "sm")), h("td", { class: "new" }, val(b)))))) : null)));
}

/** The settings tab: filters by kind, person and period. */
export async function historyTab(route) {
  const q = route.query;
  const qs = new URLSearchParams();
  for (const k of ["coll", "by", "from", "to"]) if (q.get(k)) qs.set(k, q.get(k));
  qs.set("limit", "300");
  const { items, total } = await books("GET", `changes?${qs}`);
  const go = (patch) => { const n = new URLSearchParams(q); for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); } location.hash = `#/settings/history?${n}`; };
  const coll = select("coll", [["", t("chg.allKinds")], ...COLLS.map((c) => [c, t(`chg.coll.${c}`)])], q.get("coll") ?? "", { onchange: (e) => go({ coll: e.target.value }) });
  const who = select("by", [["", t("chg.anyone")], ...S.boot.members.map((m) => [m.id, m.name])], q.get("by") ?? "", { onchange: (e) => go({ by: e.target.value }) });
  return h("div", { class: "stack" },
    h("p", { class: "muted small" }, t("chg.hint", { years: S.boot.settings.security?.historyYears ?? 3 })),
    h("div", { class: "row" }, coll, who, h("span", { class: "small muted" }, t("chg.count", { n: total }))),
    h("div", { class: "card" }, changeRows(items)));
}

/** Changes of one document (the unit page, the model page). */
export async function docHistory(coll, id) {
  try { const { items } = await books("GET", `changes?coll=${coll}&doc=${id}&limit=100`); return changeRows(items, { showDoc: false }); }
  catch { return null; }
}
