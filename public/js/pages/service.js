// Contractors (service companies, suppliers, IT) and the maintenance plan: what is overdue and what is coming.
import { h, icon, field, select, empty, fmtDate, formDialog, confirmDialog, isoDate, badge, moneyEl } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, siteName, mdlName, siteOptions, classOptions } from "../state.js";
import { CONTRACTOR_KINDS } from "/shared/model.js";
import { opLine } from "./home.js";

// ---------- contractors ----------
export async function contractors() {
  const { items } = await books("GET", "contractors");
  const edit = can("people");
  const now = Date.now();
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("ctr.title")), h("p", { class: "sub" }, t("ctr.sub"))),
      edit ? h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => contractorDialog(null) }, icon("plus"), t("ctr.add"))) : null),
    items.length ? h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("ctr.name")), h("th", {}, t("ctr.kind")), h("th", {}, t("ctr.contact")), h("th", {}, t("ctr.contract")), h("th", {}, t("ctr.sla")), h("th", {}))),
      h("tbody", {}, items.sort((a, b) => a.name.localeCompare(b.name)).map((c) => h("tr", { class: c.active === false ? "muted" : "" },
        h("td", {}, h("div", { class: "t1" }, c.name), c.taxId ? h("div", { class: "tiny faint" }, c.taxId) : null),
        h("td", {}, t(`ctr.k.${c.kind}`)),
        h("td", { class: "small" }, [c.contact, c.phone, c.email].filter(Boolean).join(" · ") || "—"),
        h("td", { class: "small" }, c.contractNo || "—", c.contractUntil ? h("div", { class: "tiny", style: c.contractUntil < now ? "color:var(--bad)" : "" }, t("ctr.until", { d: fmtDate(c.contractUntil) })) : null),
        h("td", { class: "small" }, c.slaHours ? t("ctr.slaH", { h: c.slaHours }) : "—"),
        h("td", { class: "right" }, edit ? h("button", { class: "btn sm", onclick: () => contractorDialog(c) }, icon("edit", "sm"), t("ui.edit")) : null))))))) : empty("users", t("ctr.none"), t("ctr.noneText")));
}

async function contractorDialog(c) {
  const v = (k, attrs = {}) => h("input", { value: c?.[k] ?? "", ...attrs });
  const name = v("name", { required: true, placeholder: t("ph.contractor") });
  const kind = select("kind", CONTRACTOR_KINDS.map((k) => [k, t(`ctr.k.${k}`)]), c?.kind ?? "service");
  const taxId = v("taxId", { inputmode: "numeric" }), contact = v("contact", { placeholder: t("ph.personName") }), phone = v("phone", { placeholder: "+995 5xx xx xx xx" }), email = v("email", { type: "email" });
  const contractNo = v("contractNo"), until = h("input", { type: "date", value: isoDate(c?.contractUntil) }), sla = h("input", { type: "number", min: 1, value: c?.slaHours ?? "" });
  const note = h("textarea", { rows: 2 });
  note.value = c?.note ?? "";
  const active = h("input", { type: "checkbox", checked: c ? c.active !== false : true });
  const r = await formDialog(c ? c.name : t("ctr.add"), h("div", { class: "form-grid" },
    field(t("ctr.name"), name, { req: true }), field(t("ctr.kind"), kind), field(t("set.taxId"), taxId), field(t("ctr.person"), contact), field(t("site.phone"), phone), field("E-mail", email),
    field(t("ctr.contractNo"), contractNo), field(t("ctr.contractUntil"), until), field(t("ctr.sla"), sla, { hint: t("ctr.slaHint") }), field(t("op.note"), note, { wide: true }),
    c ? h("label", { class: "check wide" }, active, h("span", {}, t("ctr.active"))) : null,
    c ? h("div", { class: "wide" }, h("button", { type: "button", class: "btn sm ghost danger-ghost", onclick: async (e) => {
      if (!(await confirmDialog(t("ctr.removeQ", { name: c.name }), { danger: true, ok: t("ui.delete") }))) return;
      if (await act(() => books("DELETE", `contractors/${c.id}`), t("ui.deleted"))) { const d = e.target.closest("dialog"); d.close(); d.remove(); go("#/contractors"); }
    } }, icon("trash", "sm"), t("ui.delete"))) : null),
  () => books(c ? "PATCH" : "POST", c ? `contractors/${c.id}` : "contractors", { name: name.value, kind: kind.value, taxId: taxId.value, contact: contact.value, phone: phone.value, email: email.value, contractNo: contractNo.value, contractUntil: until.value || null, slaHours: sla.value || null, note: note.value, active: active.checked }), { wide: true });
  if (r) go("#/contractors");
}

/** Contractor names for "vendor" inputs: a datalist to pick from while typing. */
export async function vendorList() {
  try {
    const { items } = await books("GET", "contractors");
    return h("datalist", { id: "vendors" }, items.filter((c) => c.active !== false).map((c) => h("option", { value: c.name })));
  } catch { return null; }
}

// ---------- maintenance plan ----------
export async function maintenance(route) {
  const q = route.query;
  const days = Number(q.get("days") || 30);
  const params = new URLSearchParams({ due: "soon", days: String(days), limit: "5000" });
  if (q.get("site")) params.set("site", q.get("site"));
  if (q.get("class")) params.set("class", q.get("class"));
  const [{ items }, recent] = await Promise.all([books("GET", `units?${params}`), books("GET", "ops?kind=service&limit=30")]);
  const now = Date.now();
  const nav = (patch) => { const n = new URLSearchParams(q); for (const [k, v] of Object.entries(patch)) if (v) n.set(k, v); else n.delete(k); go(`#/maintenance?${n}`); };
  const bySite = new Map();
  for (const u of items.sort((a, b) => a.nextServiceAt - b.nextServiceAt)) { if (!bySite.has(u.siteId)) bySite.set(u.siteId, []); bySite.get(u.siteId).push(u); }
  const overdue = items.filter((u) => u.nextServiceAt < now).length;
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("mnt.title")), h("p", { class: "sub" }, t("mnt.sub", { n: items.length, late: overdue })))),
    h("div", { class: "card row" },
      h("div", { class: "seg" }, [30, 60, 90].map((d) => h("button", { class: d === days ? "on" : "", onclick: () => nav({ days: String(d) }) }, t("mnt.days", { n: d })))),
      h("div", { style: "flex:1;min-width:180px" }, select("site", [["", t("units.allSites")], ...siteOptions()], q.get("site"), { onchange: (e) => nav({ site: e.target.value }) })),
      h("div", { style: "flex:1;min-width:180px" }, select("class", classOptions({ empty: t("units.allClasses") }), q.get("class"), { onchange: (e) => nav({ class: e.target.value }) }))),
    bySite.size ? [...bySite].map(([siteId, list]) => h("div", { class: "card flush" },
      h("div", { class: "card-head", style: "padding:14px 16px 0" }, h("h2", {}, siteName(siteId)), h("span", { class: "grow" }),
        can("service") ? h("a", { class: "btn sm", href: `#/ops/new/service?units=${list.filter((u) => ["in_stock", "in_service"].includes(u.state)).map((u) => u.id).join(",")}` }, icon("tool", "sm"), t("mnt.doAll", { n: list.length })) : null),
      h("div", { class: "table-wrap" }, h("table", { class: "t" }, h("tbody", {}, list.map((u) => h("tr", { class: "link", onclick: () => go(`#/units/${u.id}`) },
        h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", {}, mdlName(u.modelId)), h("td", {}, badge(u.state)),
        h("td", { class: "right" }, h("span", { class: u.nextServiceAt < now ? "strong" : "", style: u.nextServiceAt < now ? "color:var(--bad)" : "" }, fmtDate(u.nextServiceAt))),
        h("td", { class: "small muted right" }, u.lastServiceAt ? t("mnt.last", { d: fmtDate(u.lastServiceAt) }) : t("mnt.never"))))))))) : h("div", { class: "card" }, empty("tool", t("mnt.none"), t("mnt.noneText"))),
    recent.items.length ? h("div", { class: "card" }, h("h2", { style: "margin-bottom:8px" }, t("mnt.recent")), h("div", { class: "timeline" }, recent.items.map(opLine))) : null);
}
void L; void tn; void moneyEl;
