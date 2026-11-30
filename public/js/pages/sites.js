// Sites (stores, warehouses, offices…): list, site page with rooms and its equipment.
import { h, icon, field, select, l10nInput, formDialog, confirmDialog, toast, empty, fact, badge, fmtNum } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, loadBoot, mdlName, roomName, empName } from "../state.js";
import { SITE_KINDS, ROOM_KINDS } from "/shared/model.js";
import { mapView } from "./map.js";

export async function sites(route) {
  const d = await books("GET", "dashboard");
  const showArchived = route.query.get("archived") === "1";
  const list = S.boot.sites.filter((s) => !!s.archived === showArchived).sort((a, b) => L(a.name).localeCompare(L(b.name)));
  const edit = can("sites");
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.sites")), h("p", { class: "sub" }, t("site.sub"))),
      h("div", { class: "actions" },
        h("a", { class: "btn", href: showArchived ? "#/sites" : "#/sites?archived=1" }, showArchived ? t("site.active") : t("site.archived")),
        h("a", { class: "btn", href: "#/map" }, icon("map", "sm"), t("nav.map")),
        edit ? h("button", { class: "btn primary", onclick: () => siteDialog(null) }, icon("plus"), t("site.new")) : null)),
    list.length ? h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("site.name")), h("th", {}, t("site.kind")), h("th", {}, t("site.address")), h("th", {}, t("site.manager")), h("th", { class: "right" }, t("state.in_service")), h("th", { class: "right" }, t("home.total")))),
      h("tbody", {}, list.map((s) => {
        const c = d.bySite[s.id] ?? { total: 0 };
        return h("tr", { class: "link", onclick: () => go(`#/sites/${s.id}`) },
          h("td", {}, h("div", { class: "cell-main" }, h("span", { class: `thumb k-${s.kind}`, style: "color:var(--c)" }, icon(s.kind)), h("span", {}, h("div", { class: "t1" }, L(s.name)), h("div", { class: "t2" }, s.code || "")))),
          h("td", { class: "small" }, t(`kind.${s.kind}`)),
          h("td", { class: "small muted" }, [s.address, s.city].filter(Boolean).join(", ") || "—"),
          h("td", { class: "small" }, empName(s.managerId) || "—"),
          h("td", { class: "right num" }, fmtNum(c.in_service ?? 0)), h("td", { class: "right num strong" }, fmtNum(c.total)));
      })))))
      : h("div", { class: "card" }, empty("store", t("site.empty"), t("site.emptyText"), edit && !showArchived ? h("button", { class: "btn primary", onclick: () => siteDialog(null) }, icon("plus"), t("site.new")) : null)));
}

export async function siteDialog(s) {
  let kind = s?.kind ?? "store";
  const name = l10nInput(s?.name, { placeholder: phName(kind), required: true });
  const kindSel = select("kind", SITE_KINDS.map((k) => [k, t(`kind.${k}`)]), kind, { onchange: (e) => { kind = e.target.value; name.input.placeholder = phName(kind); code.placeholder = t(`ph.siteCode.${kind}`); } });
  const code = h("input", { value: s?.code ?? "", maxlength: 10, placeholder: t(`ph.siteCode.${kind}`) });
  const address = h("input", { value: s?.address ?? "", placeholder: t("ph.address") });
  const city = h("input", { value: s?.city ?? "", placeholder: t("ph.city"), list: "ge-cities" });
  const region = h("input", { value: s?.region ?? "", placeholder: t("ph.region"), list: "ge-regions" });
  const lat = h("input", { type: "number", step: "any", value: s?.lat ?? "", placeholder: "41.7151" });
  const lng = h("input", { type: "number", step: "any", value: s?.lng ?? "", placeholder: "44.8271" });
  const area = h("input", { type: "number", min: 0, value: s?.area ?? "", placeholder: "450" });
  const phone = h("input", { value: s?.phone ?? "", placeholder: "+995 32 2 00 00 00" });
  const hours = h("input", { value: s?.hours ?? "", placeholder: t("ph.hours") });
  const manager = select("manager", [["", "—"], ...S.boot.employees.filter((e) => e.active).map((e) => [e.id, e.name])], s?.managerId ?? "");
  const responsible = select("responsible", [["", "—"], ...S.boot.employees.filter((e) => e.active).map((e) => [e.id, e.name])], s?.responsibleId ?? "");
  const archived = h("input", { type: "checkbox", checked: !!s?.archived });
  const pickBtn = h("button", { type: "button", class: "btn sm", onclick: async () => {
    const r = await pickPoint(Number(lat.value) || null, Number(lng.value) || null);
    if (r) { lat.value = r[0].toFixed(6); lng.value = r[1].toFixed(6); }
  } }, icon("pin", "sm"), t("site.pickOnMap"));
  const r = await formDialog(s ? t("site.edit") : t("site.new"), h("div", { class: "form-grid" },
    field(t("site.kind"), kindSel, { req: true }), field(t("site.code"), code, { hint: t("site.codeHint") }),
    field(t("ui.name"), name.el, { req: true, wide: true }),
    field(t("site.address"), address, { wide: true }), field(t("site.city"), city), field(t("site.region"), region),
    field(t("site.lat"), lat), field(t("site.lng"), lng), h("div", { class: "field" }, h("span", {}, " "), pickBtn),
    field(t("site.area"), area), field(t("site.phone"), phone), field(t("site.hours"), hours), field(t("site.manager"), manager), field(t("site.responsible"), responsible, { hint: t("site.responsibleHint") }),
    s ? h("label", { class: "check wide" }, archived, h("span", {}, t("site.archive"), h("small", {}, t("site.archiveHint")))) : null,
    h("datalist", { id: "ge-cities" }, ["Tbilisi", "Batumi", "Kutaisi", "Rustavi", "Zugdidi", "Gori", "Poti", "Telavi", "Kobuleti", "Khashuri", "Samtredia", "Senaki", "Zestafoni", "Marneuli", "Akhaltsikhe", "Ozurgeti", "Borjomi", "Mtskheta"].map((c) => h("option", { value: c }))),
    h("datalist", { id: "ge-regions" }, ["Tbilisi", "Adjara", "Imereti", "Kvemo Kartli", "Shida Kartli", "Kakheti", "Samegrelo-Zemo Svaneti", "Guria", "Samtskhe-Javakheti", "Mtskheta-Mtianeti", "Racha-Lechkhumi and Kvemo Svaneti"].map((c) => h("option", { value: c })))),
  () => books(s ? "PATCH" : "POST", s ? `sites/${s.id}` : "sites", { kind, name: name.value(), code: code.value, address: address.value, city: city.value, region: region.value, lat: lat.value, lng: lng.value, area: area.value, phone: phone.value, hours: hours.value, managerId: manager.value || null, responsibleId: responsible.value || null, archived: archived.checked }), { wide: true });
  if (r) { toast(t("ui.saved")); await loadBoot(); go(`#/sites/${r.id}`); }
}
const phName = (kind) => ({ ka: t(`ph.site.${kind}`), en: t(`ph.site.${kind}`), ru: t(`ph.site.${kind}`) });

async function pickPoint(lat, lng) {
  let point = lat && lng ? [lat, lng] : null;
  const label = h("div", { class: "small muted" }, point ? `${point[0].toFixed(5)}, ${point[1].toFixed(5)}` : t("site.clickMap"));
  const map = await mapView({ sites: [], center: point ?? S.boot.settings.map.center, zoom: point ? 15 : S.boot.settings.map.zoom, pick: (p) => { point = p; label.textContent = `${p[0].toFixed(5)}, ${p[1].toFixed(5)}`; }, picked: point });
  map.style.height = "420px";
  return formDialog(t("site.pickOnMap"), h("div", { class: "stack tight" }, map, label), () => point ?? undefined, { wide: true, ok: t("ui.choose") });
}

export async function site(route) {
  const [id] = route.params;
  const s = S.maps.site.get(id);
  if (!s) throw Object.assign(new Error(), { code: "err.notFound" });
  const { items } = await books("GET", `units?site=${id}&limit=5000`);
  const rooms = S.boot.rooms.filter((r) => r.siteId === id);
  const edit = can("sites");
  const byState = {};
  for (const u of items) byState[u.state] = (byState[u.state] ?? 0) + 1;
  const byRoom = new Map();
  for (const u of items) { const k = u.roomId ?? ""; if (!byRoom.has(k)) byRoom.set(k, []); byRoom.get(k).push(u); }
  const map = s.lat != null && s.lng != null ? await mapView({ sites: [s], center: [s.lat, s.lng], zoom: 15 }) : null;
  if (map) map.style.height = "240px";

  return h("div", { class: "page" },
    h("div", { class: "crumbs" }, h("a", { href: "#/sites" }, t("nav.sites")), h("span", { class: "sep" }, "›"), t(`kind.${s.kind}`)),
    h("div", { class: "page-head" },
      h("div", { class: "row nowrap" }, h("span", { class: `list-item k-${s.kind}`, style: "border:0;padding:0" }, h("span", { class: "ic", style: "color:var(--c)" }, icon(s.kind))),
        h("div", {}, h("h1", {}, L(s.name), s.archived ? h("span", { class: "tag", style: "margin-left:8px" }, t("site.archivedTag")) : null), h("p", { class: "sub" }, [s.code, t(`kind.${s.kind}`), [s.address, s.city].filter(Boolean).join(", ")].filter(Boolean).join(" · ")))),
      h("div", { class: "actions" },
        can("receive") ? h("a", { class: "btn", href: `#/ops/new/receive?site=${id}` }, icon("inbox", "sm"), t("op.receive")) : null,
        can("transfer") ? h("a", { class: "btn", href: `#/ops/new/transfer?site=${id}` }, icon("truck", "sm"), t("op.transfer")) : null,
        can("audit") ? h("a", { class: "btn", href: `#/ops/new/audit?site=${id}` }, icon("list", "sm"), t("op.audit")) : null,
        edit ? h("button", { class: "btn", onclick: () => siteDialog(s) }, icon("edit", "sm"), t("ui.edit")) : null,
        edit && !items.length ? h("button", { class: "btn ghost danger-ghost", onclick: async () => {
          if (!(await confirmDialog(t("site.deleteQ"), { danger: true, ok: t("ui.delete") }))) return;
          if (await act(() => books("DELETE", `sites/${id}`), t("ui.deleted"))) { await loadBoot(); go("#/sites"); }
        } }, icon("trash", "sm")) : null)),
    h("div", { class: "kpis" }, ["in_service", "in_stock", "in_transit", "under_repair", "missing", "pending_disposal"].map((st) =>
      h("a", { class: "kpi", href: `#/units?site=${id}&state=${st}` }, h("span", { class: "k" }, t(`state.${st}`)), h("span", { class: "v" }, fmtNum(byState[st] ?? 0))))),
    h("div", { class: "cols-2-1" },
      h("div", { class: "stack" },
        h("div", { class: "card stack" },
          h("div", { class: "card-head", style: "margin:0" }, h("div", {}, h("h2", {}, t("room.title")), h("div", { class: "sub" }, t("room.sub"))), edit ? h("button", { class: "btn sm", onclick: () => roomDialog(null, id) }, icon("plus", "sm"), t("room.new")) : null),
          rooms.length ? h("div", { class: "row" }, [...new Set(rooms.map((r) => r.floor || "1"))].sort().map((f) => h("a", { class: "btn sm ghost", href: `#/sites/${id}/floor/${encodeURIComponent(f)}` }, icon("grid", "sm"), t("floor.open", { n: f })))) : null,
          rooms.length ? h("div", { class: "list" }, rooms.map((r) => h("div", { class: "list-item" },
            h("span", { class: "ic" }, icon("plan", "sm")),
            h("span", { class: "grow" }, h("div", { class: "t1" }, L(r.name)), h("div", { class: "t2" }, [t(`room.kind.${r.kind}`), r.floor ? t("room.floorN", { n: r.floor }) : null, `${(r.w / 100).toFixed(1)} × ${(r.h / 100).toFixed(1)} ${t("ui.m")}`, tn("n.units", byRoom.get(r.id)?.length ?? 0)].filter(Boolean).join(" · "))),
            h("a", { class: "btn sm", href: `#/sites/${id}/plan/${r.id}` }, icon("plan", "sm"), t("room.plan")),
            edit ? h("button", { class: "icon-btn", title: t("ui.edit"), onclick: () => roomDialog(r, id) }, icon("edit", "sm")) : null)))
            : h("p", { class: "small muted" }, t("room.empty"))),
        h("div", { class: "card flush" }, h("div", { class: "card-head" }, h("h2", {}, t("site.equipment")), h("a", { class: "small", href: `#/units?site=${id}` }, t("ui.openList"))),
          items.length ? h("div", { class: "table-wrap" }, h("table", { class: "t" }, h("tbody", {}, [...byRoom.entries()].sort((a, b) => roomName(a[0]).localeCompare(roomName(b[0]))).flatMap(([rid, list]) => [
            h("tr", {}, h("td", { colspan: 4, class: "small strong", style: "background:var(--surface-2)" }, rid ? roomName(rid) : t("room.none"), " · ", list.length)),
            ...list.slice(0, 200).map((u) => h("tr", { class: "link", onclick: () => go(`#/units/${u.id}`) },
              h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", {}, mdlName(u.modelId)), h("td", { class: "small muted" }, empName(u.holderId)), h("td", {}, badge(u.state))))]))))
            : h("div", { style: "padding:0 var(--pad) var(--pad)" }, empty("box", t("site.noUnits"), null, can("receive") ? h("a", { class: "btn primary", href: `#/ops/new/receive?site=${id}` }, t("op.receive")) : null)))),
      h("div", { class: "stack" },
        map ?? h("div", { class: "card note" }, icon("pin", "sm"), t("site.noCoords")),
        h("div", { class: "card" }, h("div", { class: "facts", style: "grid-template-columns:1fr 1fr" },
          fact(t("site.manager"), s.managerId ? h("a", { href: `#/people/${s.managerId}` }, empName(s.managerId)) : "—"),
          fact(t("site.responsible"), s.responsibleId ? h("a", { href: `#/people/${s.responsibleId}` }, empName(s.responsibleId)) : "—"),
          fact(t("site.phone"), s.phone || "—"), fact(t("site.hours"), s.hours || "—"), fact(t("site.area"), s.area ? `${s.area} ${t("ui.m2")}` : "—"),
          fact(t("site.region"), s.region || "—"), fact(t("site.coords"), s.lat != null ? `${s.lat}, ${s.lng}` : "—"))))));
}

export async function roomDialog(r, siteId) {
  const name = l10nInput(r?.name, { placeholder: t("ph.room"), required: true });
  const kind = select("kind", ROOM_KINDS.map((k) => [k, t(`room.kind.${k}`)]), r?.kind ?? "hall", { onchange: (e) => { name.input.placeholder = t(`ph.room.${e.target.value}`); } });
  const floor = h("input", { value: r?.floor ?? "", placeholder: "1" });
  const w = h("input", { type: "number", min: 1, step: "0.1", value: r ? r.w / 100 : 20, required: true });
  const hh = h("input", { type: "number", min: 1, step: "0.1", value: r ? r.h / 100 : 12, required: true });
  const res = await formDialog(r ? t("room.edit") : t("room.new"), h("div", { class: "form-grid" },
    field(t("room.kindL"), kind), field(t("ui.name"), name.el, { req: true }), field(t("room.floor"), floor),
    field(t("room.w"), w, { req: true }), field(t("room.h"), hh, { req: true }),
    r ? h("div", { class: "field" }, h("span", {}, " "), h("button", { type: "button", class: "btn ghost danger-ghost", onclick: async (e) => {
      if (!(await confirmDialog(t("room.deleteQ"), { danger: true, ok: t("ui.delete") }))) return;
      if (await act(() => books("DELETE", `rooms/${r.id}`), t("ui.deleted"))) { e.target.closest("dialog").close(); e.target.closest("dialog").remove(); await loadBoot(); go(`#/sites/${siteId}`); }
    } }, icon("trash", "sm"), t("ui.delete"))) : null),
  () => books(r ? "PATCH" : "POST", r ? `rooms/${r.id}` : "rooms", { siteId, name: name.value(), kind: kind.value, floor: floor.value, w: Math.round(Number(w.value) * 100), h: Math.round(Number(hh.value) * 100) }));
  if (res) { toast(t("ui.saved")); await loadBoot(); go(`#/sites/${siteId}`); }
}
