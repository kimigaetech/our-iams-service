// Equipment: the list (filters, bulk operations, saved views, CSV) and the unit card.
import { h, icon, fmtNum, fmtDate, badge, empty, field, select, fact, moneyEl, moneyInput, formDialog, isoDate, toast, ago } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books, photo, upload } from "../api.js";
import { S, can, go, act, clsPath, mdlName, siteName, roomName, empName, siteOptions, classOptions, reasonName } from "../state.js";
import { STATES, OPS, ACTIVE } from "/shared/model.js";
import { fieldsOf } from "/shared/tree.js";
import { opLine } from "./home.js";
import { docHistory } from "./history.js";
import { printLabels } from "./labels.js";
import { responsibleOf } from "./accounting.js";
import { lifeYearsOf, bookValue } from "/shared/accounting.js";
import { writeXlsx, download } from "../xlsx.js";

/** Operations a set of units can go through right now (all of them must allow it). */
export function opsFor(units) {
  return Object.entries(OPS).filter(([k, o]) => o.from && can(o.perm) && k !== "accept" && units.length && units.every((u) => o.from.includes(u.state))).map(([k]) => k);
}
const OPI = { transfer: "truck", assign: "user", commission: "play", reserve: "pause", repair: "wrench", repair_done: "wrench", service: "tool", dispose: "trash" };

export async function units(route) {
  const q = route.query;
  const params = new URLSearchParams(q);
  if (!params.has("limit")) params.set("limit", "500");
  const { items, total } = await books("GET", `units?${params}`);
  const sel = new Set();
  const page = h("div", { class: "page" });

  const setQ = (patch) => {
    const n = new URLSearchParams(q);
    for (const [k, v] of Object.entries(patch)) if (v) n.set(k, v); else n.delete(k);
    n.delete("limit");
    go(`#/units${n.toString() ? `?${n}` : ""}`);
  };
  const stateNow = q.get("state") ?? "";
  const chips = h("div", { class: "chips" },
    h("button", { class: `chip${!stateNow && q.get("all") !== "1" ? " on" : ""}`, onclick: () => setQ({ state: "", all: "" }) }, t("units.onBooks")),
    STATES.map((s) => h("button", { class: `chip${stateNow === s ? " on" : ""}`, onclick: () => setQ({ state: s, all: "" }) }, t(`state.${s}`))),
    h("button", { class: `chip${q.get("all") === "1" && !stateNow ? " on" : ""}`, onclick: () => setQ({ all: "1", state: "" }) }, t("units.everything")));
  const search = h("input", { type: "search", value: q.get("q") ?? "", placeholder: t("units.searchPh"), onkeydown: (e) => { if (e.key === "Enter") setQ({ q: search.value.trim() }); } });
  const filters = h("div", { class: "row" },
    h("div", { style: "flex:2;min-width:220px" }, search),
    h("div", { style: "flex:1;min-width:180px" }, select("site", [["", t("units.allSites")], ...siteOptions()], q.get("site"), { onchange: (e) => setQ({ site: e.target.value }) })),
    h("div", { style: "flex:1;min-width:180px" }, select("class", classOptions({ empty: t("units.allClasses") }), q.get("class"), { onchange: (e) => setQ({ class: e.target.value, ex: "" }) })),
    h("div", { style: "flex:1;min-width:160px" }, select("holder", [["", t("units.anyHolder")], ...S.boot.employees.filter((e) => e.active).map((e) => [e.id, e.name])], q.get("holder"), { onchange: (e) => setQ({ holder: e.target.value }) })));

  const bulk = h("div", { class: "bulk hidden" });
  const drawBulk = () => {
    const chosen = items.filter((u) => sel.has(u.id));
    bulk.classList.toggle("hidden", !chosen.length);
    const ops = opsFor(chosen);
    bulk.replaceChildren(h("b", {}, tn("n.selected", chosen.length)),
      ops.map((k) => h("a", { class: "btn sm", href: `#/ops/new/${k}?units=${chosen.map((u) => u.id).join(",")}` }, icon(OPI[k], "sm"), t(`op.${k}`))),
      !ops.length ? h("span", { class: "small", style: "opacity:.8" }, t("units.noCommonOp")) : null,
      h("span", { class: "grow" }),
      h("button", { class: "btn sm", onclick: () => printLabels(chosen.map((u) => u.id)) }, icon("qr", "sm"), t("lbl.print")),
      h("button", { class: "btn sm", onclick: () => { sel.clear(); tbody.querySelectorAll("input").forEach((c) => (c.checked = false)); all.checked = false; drawBulk(); } }, t("ui.clear")));
  };
  const all = h("input", { type: "checkbox", "aria-label": t("ui.selectAll"), onchange: () => { for (const u of items) all.checked ? sel.add(u.id) : sel.delete(u.id); tbody.querySelectorAll("tr").forEach((tr) => { tr.querySelector("input").checked = all.checked; tr.classList.toggle("sel", all.checked); }); drawBulk(); } });
  const sortBy = q.get("sort") ?? "invNo", dir = q.get("dir") ?? "asc";
  const th = (key, label, cls = "") => h("th", { class: `sortable ${cls}`, onclick: () => setQ({ sort: key, dir: sortBy === key && dir === "asc" ? "desc" : "asc" }) }, label, sortBy === key ? (dir === "asc" ? " ↑" : " ↓") : "");
  const tbody = h("tbody", {}, items.map((u) => {
    const m = S.maps.mdl.get(u.modelId);
    const cb = h("input", { type: "checkbox", "aria-label": u.invNo, onclick: (e) => e.stopPropagation(), onchange: (e) => { e.target.checked ? sel.add(u.id) : sel.delete(u.id); e.target.closest("tr").classList.toggle("sel", e.target.checked); drawBulk(); } });
    return h("tr", { class: "link", onclick: () => go(`#/units/${u.id}`) },
      h("td", { class: "chk" }, cb),
      h("td", {}, h("div", { class: "cell-main" }, photo(u.photo ?? m?.photo, { cls: "thumb", ic: S.maps.cls.get(u.classId)?.icon || "box" }),
        h("span", { class: "grow" }, h("div", { class: "t1" }, L(m?.name) || "—"), h("div", { class: "t2" }, h("span", { class: "inv" }, u.invNo), u.serial ? ` · S/N ${u.serial}` : "")))),
      h("td", { class: "small muted" }, L(S.maps.cls.get(u.classId)?.name)),
      h("td", {}, badge(u.state)),
      h("td", {}, h("div", {}, siteName(u.siteId)), u.roomId ? h("div", { class: "small muted" }, roomName(u.roomId)) : null),
      h("td", { class: "small" }, empName(u.holderId) || h("span", { class: "faint" }, "—")),
      h("td", { class: "right" }, moneyEl(u.cost)));
  }));

  const saveView = async () => {
    const name = h("input", { required: true, placeholder: t("units.viewPh") });
    const r = await formDialog(t("units.saveView"), field(t("ui.name"), name), () => name.value.trim());
    if (!r) return;
    const n = new URLSearchParams(q); n.delete("limit");
    const views = [...(S.boot.prefs?.views ?? []), { id: Math.random().toString(36).slice(2, 9), name: r, q: n.toString() }];
    S.boot.prefs = await act(() => books("PUT", "prefs", { views }), t("units.viewSaved")) ?? S.boot.prefs;
  };
  /** The list as a spreadsheet, with the book value of today and the unit-level characteristics. */
  const xlsx = () => {
    const set = S.boot.settings;
    const specKeys = [...new Map(S.boot.classes.flatMap((c) => (c.fields ?? []).filter((f) => f.level === "unit").map((f) => [f.key, f]))).values()];
    const head = [t("unit.invNo"), "S/N", t("unit.model"), t("unit.class"), t("unit.state"), t("unit.site"), t("unit.room"), t("unit.holder"), t("acc.responsible"), t("acc.cost"), t("acc.currency"), t("acc.book"), t("unit.acquired"), t("unit.warranty"), t("unit.nextService"), ...specKeys.map((f) => L(f.label))];
    const rows = items.map((u) => {
      const m = S.maps.mdl.get(u.modelId);
      const v = bookValue(u, lifeYearsOf(S.boot.classes, m, set, S.ix), set);
      const d = (ms) => (ms ? new Date(ms) : "");
      return [u.invNo, u.serial ?? "", L(m?.name), clsPath(u.classId), t(`state.${u.state}`), siteName(u.siteId), roomName(u.roomId), empName(u.holderId), responsibleOf(u), u.cost ? { v: u.cost.minor / 100 } : "", u.cost?.cur ?? "", v ? { v: v.book / 100 } : "", d(u.acquiredAt), d(u.warrantyUntil), d(u.nextServiceAt), ...specKeys.map((f) => u.specs?.[f.key] ?? "")];
    });
    download(writeXlsx([{ name: t("nav.units"), rows: [head, ...rows], widths: [16, 16, 30, 30, 14, 22, 16, 20, 20, 12, 8, 12, 12, 12, 12] }]), `units-${isoDate(Date.now())}.xlsx`);
  };
  const title = q.get("due") === "service" ? t("home.serviceOverdue") : q.get("due") === "warranty" ? t("home.warranty") : q.get("class") ? L(S.maps.cls.get(q.get("class"))?.name) : t("nav.units");

  page.append(
    h("div", { class: "page-head" },
      h("div", {}, h("h1", {}, title), h("p", { class: "sub" }, tn("n.found", total), q.get("ex") ? ` · ${t("home.remainder")}` : "")),
      h("div", { class: "actions" },
        h("button", { class: "btn", onclick: saveView }, icon("star", "sm"), t("units.saveView")),
        h("button", { class: "btn", onclick: xlsx }, icon("download", "sm"), "XLSX"),
        can("receive") ? h("a", { class: "btn", href: "#/import" }, icon("upload", "sm"), t("imp.title")) : null,
        can("receive") ? h("a", { class: "btn primary", href: "#/ops/new/receive" }, icon("inbox", "sm"), t("op.receive")) : null)),
    h("div", { class: "card stack tight" }, filters, chips),
    items.length ? h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", { class: "chk" }, all), th("invNo", t("unit.equipment")), h("th", {}, t("unit.class")), th("state", t("unit.state")), th("siteId", t("unit.where")), h("th", {}, t("unit.holder")), th("cost", t("unit.cost"), "right"))),
      tbody)), total > items.length ? h("p", { class: "small muted", style: "padding:12px" }, t("units.more", { n: items.length, total })) : null)
      : h("div", { class: "card" }, empty("box", t("units.empty"), S.boot.models.length ? t("units.emptyText") : t("units.emptyNoModels"),
        can("receive") ? h("a", { class: "btn primary", href: S.boot.models.length ? "#/ops/new/receive" : "#/catalog" }, S.boot.models.length ? t("op.receive") : t("nav.catalog")) : null)),
    bulk);
  return page;
}

export async function unit(route) {
  const [id] = route.params;
  const { unit: u, ops, mounted } = await books("GET", `units/${id}`);
  const m = S.maps.mdl.get(u.modelId);
  const fields = fieldsOf(S.boot.classes, u.classId, S.ix);
  const avail = opsFor([u]);
  const pending = ops.find((o) => o.id === u.opId);

  const specs = fields.map((f) => {
    const v = f.level === "unit" ? u.specs?.[f.key] : m?.specs?.[f.key];
    return fact(h("span", {}, L(f.label), " ", h("span", { class: "tag" }, t(`fld.level.${f.level}`))), f.type === "bool" ? (v ? t("ui.yes") : v === false ? t("ui.no") : "—") : f.type === "date" && v ? fmtDate(Date.parse(v)) : v || "—");
  });

  const host = u.mountedOn ? await books("GET", `units/${u.mountedOn}`).then((r) => r.unit).catch(() => null) : null;
  const book = bookValue(u, lifeYearsOf(S.boot.classes, m, S.boot.settings, S.ix), S.boot.settings);
  const nextService = u.nextServiceAt ? h("span", { class: u.nextServiceAt < Date.now() && ACTIVE.includes(u.state) ? "strong" : "", style: u.nextServiceAt < Date.now() && ACTIVE.includes(u.state) ? "color:var(--bad)" : "" }, fmtDate(u.nextServiceAt)) : "—";

  return h("div", { class: "page" },
    h("div", { class: "crumbs" }, h("a", { href: "#/units" }, t("nav.units")), h("span", { class: "sep" }, "›"), clsPath(u.classId)),
    h("div", { class: "card" }, h("div", { class: "hero" },
      h("div", { class: "photo" }, photo(u.photo ?? m?.photo, { full: true, ic: S.maps.cls.get(u.classId)?.icon || "box" })),
      h("div", { class: "grow stack tight" },
        h("div", { class: "row" }, h("span", { class: "inv", style: "font-size:1.1em" }, u.invNo), badge(u.state)),
        h("h1", {}, L(m?.name) || "—"),
        h("div", { class: "muted" }, [m?.maker, u.serial ? `S/N ${u.serial}` : null].filter(Boolean).join(" · ")),
        pending ? h("a", { class: "note warn", href: `#/ops/${pending.id}` }, icon("clock", "sm"), t(u.state === "in_transit" ? "unit.inTransitNote" : "unit.pendingNote", { no: pending.no, site: siteName(pending.toSiteId) })) : null,
        h("div", { class: "row" },
          avail.map((k) => h("a", { class: "btn sm", href: `#/ops/new/${k}?units=${u.id}` }, icon(OPI[k], "sm"), t(`op.${k}`))),
          h("a", { class: "btn sm ghost", href: `#/labels?units=${u.id}` }, icon("qr", "sm"), t("lbl.one")),
          can("request") && u.state !== "disposed" ? h("a", { class: "btn sm ghost", href: `#/requests/new?unit=${u.id}` }, icon("wrench", "sm"), t("rq.report")) : null,
          can("assign") && u.state !== "disposed" ? h("button", { class: "btn sm ghost", onclick: () => editUnit(u, fields) }, icon("edit", "sm"), t("ui.edit")) : null)))),
    h("div", { class: "cols-2-1" },
      h("div", { class: "stack" },
        h("div", { class: "card" }, h("div", { class: "card-head" }, h("h2", {}, t("unit.facts"))),
          h("div", { class: "facts" },
            fact(t("unit.class"), clsPath(u.classId)),
            fact(t("unit.model"), m ? h("a", { href: `#/models/${m.id}` }, L(m.name)) : "—"),
            fact(t("unit.site"), h("a", { href: `#/sites/${u.siteId}` }, siteName(u.siteId))),
            fact(t("unit.room"), roomName(u.roomId) || "—"),
            fact(t("unit.holder"), u.holderId ? h("a", { href: `#/people/${u.holderId}` }, empName(u.holderId)) : "—"),
            fact(t("unit.cost"), moneyEl(u.cost)),
            book ? fact(t("acc.book"), h("span", { title: t("acc.bookHint", { life: book.life, months: book.months, total: book.total }) }, moneyEl({ minor: book.book, cur: book.cur }), h("span", { class: "tiny faint" }, ` · ${book.months}/${book.total} ${t("acc.monthsShort")}`))) : null,
            fact(t("acc.responsible"), responsibleOf(u) || "—"),
            fact(t("unit.acquired"), fmtDate(u.acquiredAt)),
            fact(t("unit.warranty"), fmtDate(u.warrantyUntil)),
            fact(t("unit.lastService"), fmtDate(u.lastServiceAt)),
            fact(t("unit.nextService"), nextService),
            fact(t("unit.supplier"), [u.supplier, u.docNo].filter(Boolean).join(" · ") || "—"),
            host ? fact(t("unit.mountedOn"), h("a", { href: `#/units/${host.id}` }, `${host.invNo} · ${mdlName(host.modelId)}`)) : null,
            u.lastSeenAt ? fact(t("unit.lastSeen"), fmtDate(u.lastSeenAt)) : null),
          u.note ? h("p", { class: "note", style: "margin-top:14px" }, u.note) : null),
        specs.length ? h("div", { class: "card" }, h("div", { class: "card-head" }, h("h2", {}, t("unit.specs")), h("span", { class: "small muted" }, t("unit.specsHint"))), h("div", { class: "facts" }, specs)) : null,
        kitCard(u, m, mounted, host)),
      h("div", { class: "stack" },
        h("div", { class: "card" }, h("div", { class: "card-head" }, h("h2", {}, t("unit.history")), h("span", { class: "small muted" }, tn("n.ops", ops.length))),
          ops.length ? h("div", { class: "timeline" }, ops.map((o) => opLine({ ...o, count: o.unitIds.length, first: null }))) : h("p", { class: "muted small" }, t("home.noOps"))),
        can("request") ? await unitRequests(u.id) : null,
        can("history") ? h("div", { class: "card" }, h("div", { class: "card-head" }, h("h2", {}, t("chg.title"))), await docHistory("units", u.id)) : null)));
}

async function unitRequests(id) {
  try {
    const { items } = await books("GET", `requests?unit=${id}&all=1&limit=20`);
    if (!items.length) return null;
    const { requestLine } = await import("./requests.js");
    return h("div", { class: "card" }, h("div", { class: "card-head" }, h("h2", {}, t("rq.title"))), h("div", { class: "timeline" }, items.map(requestLine)));
  } catch { return null; }
}

/** Components mounted on this unit, assembling from stock by the model's kit, taking apart. */
function kitCard(u, m, mounted, host) {
  const canEdit = can("assign") && !["disposed", "in_transit", "pending_disposal"].includes(u.state) && !host;
  if (!mounted.length && !m?.kit?.length && !canEdit) return null;
  if (!mounted.length && !m?.kit?.length) return h("div", { class: "card row" }, h("span", { class: "small muted grow" }, t("kit.noneHint")), h("button", { class: "btn sm", onclick: () => assemble(u, m) }, icon("layers", "sm"), t("kit.assemble")));
  return h("div", { class: "card stack" }, h("div", { class: "card-head", style: "margin:0" }, h("h2", {}, t("unit.mounted")), h("span", { class: "grow" }),
    canEdit ? h("button", { class: "btn sm", onclick: () => assemble(u, m) }, icon("plus", "sm"), t("kit.add")) : null,
    canEdit && mounted.length ? h("button", { class: "btn sm ghost", onclick: async () => { if (await act(() => books("POST", "ops", { kind: "disassemble", hostId: u.id }), t("kit.disassembled"))) go(`#/units/${u.id}`); } }, t("kit.disassemble")) : null),
    m?.kit?.length ? h("div", { class: "chips" }, m.kit.map((k) => { const have = mounted.filter((x) => x.modelId === k.modelId).length; return h("span", { class: `chip${have >= k.qty ? " on" : ""}` }, `${mdlName(k.modelId)} ${have}/${k.qty}`); })) : null,
    mounted.length ? h("div", { class: "list" }, mounted.map((x) => h("a", { class: "list-item", href: `#/units/${x.id}` }, h("span", { class: "inv" }, x.invNo), mdlName(x.modelId), badge(x.state)))) : null);
}

async function assemble(u, m) {
  const { items } = await books("GET", `units?site=${u.siteId}&state=in_stock,in_service&limit=2000`);
  const free = items.filter((x) => x.id !== u.id && !x.mountedOn);
  const want = new Map((m?.kit ?? []).map((k) => [k.modelId, k.qty]));
  const picked = new Set();
  // Suggest by the kit: as many units of each model as it needs, from stock first.
  for (const [modelId, qty] of want) free.filter((x) => x.modelId === modelId).sort((a, b) => (a.state === "in_stock" ? -1 : 1) - (b.state === "in_stock" ? -1 : 1)).slice(0, qty).forEach((x) => picked.add(x.id));
  const list = h("div", { class: "picker", style: "max-height:360px" }, h("table", { class: "t" }, h("tbody", {}, free.sort((a, b) => (want.has(b.modelId) - want.has(a.modelId))).map((x) => {
    const cb = h("input", { type: "checkbox", checked: picked.has(x.id), onchange: (e) => (e.target.checked ? picked.add(x.id) : picked.delete(x.id)) });
    return h("tr", {}, h("td", { class: "chk" }, cb), h("td", {}, h("span", { class: "inv" }, x.invNo)), h("td", {}, mdlName(x.modelId), want.has(x.modelId) ? h("span", { class: "tag", style: "margin-left:6px" }, t("kit.inSpec")) : null), h("td", {}, badge(x.state)));
  }))));
  const r = await formDialog(t("kit.assembleTitle", { inv: u.invNo }), h("div", { class: "stack" }, h("p", { class: "small muted" }, t("kit.assembleHint")), free.length ? list : h("p", {}, t("kit.noFree"))),
    () => (picked.size ? books("POST", "ops", { kind: "assemble", hostId: u.id, componentIds: [...picked] }) : undefined), { wide: true, ok: t("kit.assemble") });
  if (r) go(`#/units/${u.id}`);
}

async function editUnit(u, fields) {
  const inv = h("input", { value: u.invNo, required: true });
  const serial = h("input", { value: u.serial ?? "", placeholder: t("ph.serial") });
  const cost = moneyInput(u.cost, S.boot.settings.currency);
  const acquired = h("input", { type: "date", value: isoDate(u.acquiredAt) });
  const warranty = h("input", { type: "date", value: isoDate(u.warrantyUntil) });
  const next = h("input", { type: "date", value: isoDate(u.nextServiceAt) });
  const note = h("textarea", { rows: 2, placeholder: t("ph.unitNote") }, u.note ?? "");
  note.value = u.note ?? "";
  const file = h("input", { type: "file", accept: "image/*" });
  const siblings = (await books("GET", `units?site=${u.siteId}&limit=2000`)).items.filter((x) => x.id !== u.id && x.state !== "disposed");
  const mount = select("mount", [["", t("unit.notMounted")], ...siblings.map((x) => [x.id, `${x.invNo} · ${mdlName(x.modelId)}`])], u.mountedOn ?? "");
  const unitFields = fields.filter((f) => f.level === "unit");
  const inputs = unitFields.map((f) => [f, specInput(f, u.specs?.[f.key])]);
  const r = await formDialog(t("unit.edit"), h("div", { class: "form-grid" },
    field(t("unit.invNo"), inv, { req: true }), field(t("unit.serial"), serial),
    field(t("unit.cost"), cost.el), field(t("unit.acquired"), acquired), field(t("unit.warranty"), warranty), field(t("unit.nextService"), next),
    ...inputs.map(([f, i]) => field(L(f.label), i.el, { req: f.required })),
    field(t("unit.mountedOn"), mount, { hint: t("unit.mountHint"), wide: true }),
    field(t("unit.photo"), file, { wide: true }), field(t("unit.note"), note, { wide: true })), async () => {
    const b = { invNo: inv.value, serial: serial.value, cost: cost.value(), acquiredAt: acquired.value || null, warrantyUntil: warranty.value || null, nextServiceAt: next.value || null, note: note.value, mountedOn: mount.value || null,
      specs: Object.fromEntries(inputs.map(([f, i]) => [f.key, i.value()])) };
    if (file.files[0]) b.photo = await upload(file.files[0]);
    return books("PATCH", `units/${u.id}`, b);
  }, { wide: true });
  if (r) { toast(t("ui.saved")); go(location.hash); }
}

/** An input for a class field; value() returns the stored value. */
export function specInput(f, v) {
  if (f.type === "bool") { const el = h("input", { type: "checkbox", checked: !!v }); return { el: h("label", { class: "check" }, el, t("ui.yes")), value: () => el.checked }; }
  if (f.type === "select") { const el = select(f.key, [["", "—"], ...(f.options ?? []).map((o) => [o, o])], v ?? ""); return { el, value: () => el.value }; }
  const el = h("input", { type: f.type === "number" ? "number" : f.type === "date" ? "date" : "text", step: f.type === "number" ? "any" : null, value: v ?? "", required: f.required || null });
  return { el, value: () => el.value };
}
void reasonName; void ago;
