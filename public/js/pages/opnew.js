// New operation: choose what happens, choose the units, fill in what the act needs, see the result before saving.
import { h, icon, field, select, badge, moneyInput, isoDate, empty, errText, fmtNum, l10nInput } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books, upload, photo } from "../api.js";
import { S, can, go, siteOptions, reasonOptions, mdlName, siteName, inScope, classOptions } from "../state.js";
import { OPS, OP_MENU } from "/shared/model.js";
import { fieldsOf, exampleOf } from "/shared/tree.js";
import { specInput } from "./units.js";
import { refreshCounts } from "../app.js";
import { photosInput } from "../media.js";

/** Is this field required by the protocol of acts for this step? */
export const P = (step, key) => !!S.boot.settings.protocol?.[step]?.includes(key);
/** Refuses before uploading anything when a required photo report is empty. */
const needPhotos = (step, ph) => { if (P(step, "photo") && !ph.count()) throw Object.assign(new Error("err.protocol"), { code: "err.protocol", params: { field: "photo" } }); };

const OPI = { receive: "inbox", transfer: "truck", assign: "user", commission: "play", reserve: "pause", repair: "wrench", repair_done: "wrench", service: "tool", dispose: "trash", audit: "list" };
const TO = { transfer: "in_transit", commission: "in_service", reserve: "in_stock", repair: "under_repair", dispose: "pending_disposal" };

export async function opNew(route) {
  const [kind] = route.params;
  if (!kind) return menu();
  if (!OPS[kind] || kind === "accept") return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.kind")));
  if (!can(OPS[kind].perm)) return h("div", { class: "page" }, h("div", { class: "note bad" }, icon("alert"), t("err.forbidden")));
  const page = h("div", { class: "page narrow" },
    h("div", { class: "crumbs" }, h("a", { href: "#/ops" }, t("nav.ops")), h("span", { class: "sep" }, "›"), h("a", { href: "#/ops/new" }, t("op.new"))),
    h("div", { class: "page-head" }, h("div", { class: "row nowrap" }, h("span", { class: "op-card", style: "padding:0;border:0;background:none" }, h("span", { class: "ic" }, icon(OPI[kind]))),
      h("div", {}, h("h1", {}, t(`op.${kind}`)), h("p", { class: "sub" }, t(`op.${kind}.d`))))));
  page.append(kind === "receive" ? await receiveForm(route) : kind === "audit" ? auditForm(route) : await unitOpForm(kind, route));
  return page;
}

function menu() {
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("op.new")), h("p", { class: "sub" }, t("op.menuHint")))),
    h("div", { class: "op-grid" }, OP_MENU.map((k) => h("a", { class: `op-card${can(OPS[k].perm) ? "" : " off"}`, href: `#/ops/new/${k}` },
      h("span", { class: "ic" }, icon(OPI[k])), h("span", {}, h("b", {}, t(`op.${k}`)), h("span", {}, t(`op.${k}.d`)))))),
    h("div", { class: "note" }, icon("alert", "sm"), h("span", {}, t("op.acceptHint"))));
}

function submitBar(label, run, summary) {
  const err = h("div", { class: "note bad hidden" });
  const btn = h("button", { class: "btn primary lg", type: "button" }, label);
  btn.onclick = async () => {
    btn.disabled = true; err.classList.add("hidden");
    try {
      const op = await run();
      if (op) { await refreshCounts(); go(`#/ops/${op.id}`); }
    } catch (e) { err.textContent = errText(e); err.classList.remove("hidden"); }
    finally { btn.disabled = false; }
  };
  return h("div", { class: "stack tight" }, summary, err, h("div", { class: "row", style: "justify-content:flex-end" }, h("a", { class: "btn lg", href: "#/ops/new" }, t("ui.cancel")), btn));
}

// ---------- receive ----------
async function receiveForm(route) {
  const q = route.query;
  const set = S.boot.settings;
  if (!S.boot.sites.length || !S.boot.models.length) {
    return h("div", { class: "card" }, empty("inbox", t("rcv.needSetup"), t("rcv.needSetupText"),
      !S.boot.sites.length ? h("a", { class: "btn", href: "#/sites" }, t("onb.sites")) : null,
      !S.boot.models.length ? h("a", { class: "btn", href: "#/catalog" }, t("onb.models")) : null));
  }
  const site = select("site", [["", t("ui.choose")], ...siteOptions(inScopeSite)], q.get("site") ?? (S.boot.sites.filter(inScopeSite).length === 1 ? S.boot.sites.filter(inScopeSite)[0].id : ""), { required: true });
  const room = select("room", [], "");
  const fillRooms = () => room.replaceChildren(...[["", t("rcv.noRoom")], ...S.boot.rooms.filter((r) => r.siteId === site.value).map((r) => [r.id, L(r.name)])].map(([v, l]) => h("option", { value: v }, l)));
  site.addEventListener("change", () => { fillRooms(); drawSummary(); });
  fillRooms();

  // Model: class filter + model list; the fields below follow the chosen model's class.
  const clsSel = select("cls", classOptions({ empty: t("units.allClasses") }), "");
  const model = select("model", [], q.get("model") ?? "", { required: true });
  const fillModels = () => {
    const ids = clsSel.value ? new Set(subtreeIds(clsSel.value)) : null;
    const list = S.boot.models.filter((m) => !ids || ids.has(m.classId)).sort((a, b) => L(a.name).localeCompare(L(b.name)));
    const cur = model.value;
    model.replaceChildren(h("option", { value: "" }, t("ui.choose")), ...list.map((m) => h("option", { value: m.id, selected: m.id === cur }, `${L(m.name)}${m.maker ? ` · ${m.maker}` : ""}`)));
  };
  clsSel.addEventListener("change", () => { fillModels(); drawFields(); });
  fillModels();
  if (q.get("model")) model.value = q.get("model");

  const qty = h("input", { type: "number", min: 1, max: 500, value: 1, required: true });
  const serials = h("textarea", { rows: 3, placeholder: t("rcv.serialsPh") });
  const cost = moneyInput(null, set.currency);
  const acquired = h("input", { type: "date", value: isoDate(Date.now()) });
  const warranty = h("input", { type: "date" });
  const supplier = h("input", { placeholder: t("ph.supplier") });
  const docNo = h("input", { placeholder: t("ph.docNo") });
  const reason = select("reason", [["", "—"], ...reasonOptions("receive")], "purchase");
  const state = h("div", { class: "seg" });
  let stateVal = set.receiveState;
  const drawState = () => state.replaceChildren(...["in_stock", "in_service"].map((s) => h("button", { type: "button", class: s === stateVal ? "on" : "", onclick: () => { stateVal = s; drawState(); drawSummary(); } }, t(`state.${s}`))));
  drawState();
  const holder = select("holder", [["", t("unit.noHolder")], ...S.boot.employees.filter((e) => e.active).map((e) => [e.id, e.name])], "");
  const photos = photosInput({ required: P("receive", "photo") });
  const note = h("textarea", { rows: 2, placeholder: t("ph.opNote") });
  const fieldsBox = h("div", { class: "form-grid" });
  let specInputs = [];
  const drawFields = () => {
    const m = S.maps.mdl.get(model.value);
    specInputs = m ? fieldsOf(S.boot.classes, m.classId, S.ix).filter((f) => f.level === "unit").map((f) => [f, specInput(f)]) : [];
    fieldsBox.replaceChildren(...specInputs.map(([f, i]) => field(L(f.label), i.el, { req: f.required, hint: t("rcv.sameForAll") })));
    if (m?.price && !cost.value()) { cost.el.querySelector("input").value = m.price.minor / 100; cost.el.querySelector("select").value = m.price.cur; }
    const ex = m ? null : exampleOf(S.boot.classes, clsSel.value, S.ix);
    modelHint.textContent = m ? [L(S.maps.cls.get(m.classId)?.name), m.maker, m.sku].filter(Boolean).join(" · ") : ex ? t("rcv.modelHint", { ex: L(ex) }) : t("rcv.modelHintAny");
    preview.replaceChildren(m ? photo(m.photo, { cls: "thumb", ic: S.maps.cls.get(m.classId)?.icon || "box" }) : "");
    drawSummary();
  };
  const modelHint = h("span", { class: "hint" });
  const preview = h("span", { class: "cell-main" });
  model.addEventListener("change", drawFields);
  qty.addEventListener("input", () => drawSummary());

  const summary = h("div", { class: "result" });
  const drawSummary = () => {
    const n = Math.max(1, Number(qty.value) || 1);
    const s = S.maps.site.get(site.value);
    const sample = set.invPattern.replace(/\{seq(?::(\d))?\}/g, (_, d) => "0".repeat(Number(d || 1) - 1) + "1").replace(/\{site\}/g, s?.code || "S").replace(/\{class\}/g, "EQ").replace(/\{yyyy\}/g, new Date().getFullYear()).replace(/\{yy\}/g, String(new Date().getFullYear()).slice(2));
    summary.replaceChildren(icon("check"), h("span", {}, t("rcv.summary", { n: tn("n.units", n), site: s ? L(s.name) : "…", state: t(`state.${stateVal}`) }), " ", h("span", { class: "small muted" }, t("rcv.invSample", { inv: sample }))));
  };
  drawFields();

  const run = async () => {
    const b = {
      kind: "receive", siteId: site.value, roomId: room.value || null, modelId: model.value, qty: Number(qty.value), serials: serials.value,
      cost: cost.value(), acquiredAt: acquired.value || null, warrantyUntil: warranty.value || null, supplier: supplier.value, docNo: docNo.value,
      reason: reason.value || null, state: stateVal, holderId: holder.value || null, note: note.value,
      specs: Object.fromEntries(specInputs.map(([f, i]) => [f.key, i.value()]).filter(([, v]) => v !== "" && v != null)),
    };
    needPhotos("receive", photos);
    b.photos = await photos.value();
    return books("POST", "ops", b);
  };

  return h("div", { class: "stack" },
    h("div", { class: "card stack" }, h("h2", {}, t("rcv.what")),
      h("div", { class: "form-grid" },
        field(t("unit.class"), clsSel),
        field(t("unit.model"), model, { req: true, hint: modelHint }),
        h("div", { class: "field" }, h("span", {}, " "), h("div", { class: "row" }, preview, can("catalog") ? h("a", { class: "btn sm ghost", href: `#/catalog${clsSel.value ? `/${clsSel.value}` : ""}` }, icon("plus", "sm"), t("cat.newModel")) : null)),
        field(t("rcv.qty"), qty, { req: true }),
        field(t("rcv.serials"), serials, { wide: true, req: P("receive", "serials"), hint: t(P("receive", "serials") ? "rcv.serialsReq" : "rcv.serialsHint") })),
      fieldsBox),
    h("div", { class: "card stack" }, h("h2", {}, t("rcv.where")),
      h("div", { class: "form-grid" },
        field(t("unit.site"), site, { req: true }), field(t("unit.room"), room, { req: P("receive", "room") }), field(t("unit.holder"), holder, { req: P("receive", "holder") }),
        field(t("rcv.state"), state, { hint: t("rcv.stateHint") }))),
    h("div", { class: "card stack" }, h("h2", {}, t("rcv.docs")),
      h("div", { class: "form-grid" },
        field(t("op.reason"), reason), field(t("rcv.costEach"), cost.el, { req: P("receive", "cost") }), field(t("unit.acquired"), acquired), field(t("unit.warranty"), warranty, { req: P("receive", "warranty") }),
        field(t("unit.supplier"), supplier, { req: P("receive", "supplier") }), field(t("op.docNo"), docNo, { req: P("receive", "docNo") }),
        field(t("op.note"), note, { wide: true, req: P("receive", "note") }),
        field(t("op.photos"), photos.el, { wide: true, req: P("receive", "photo"), hint: t("rcv.photoHint") }))),
    submitBar(t("rcv.submit"), run, summary));
}
const inScopeSite = (s) => inScope(s.id);
function subtreeIds(id) { const out = [id]; for (const k of S.ix.kids.get(id) ?? []) out.push(...subtreeIds(k.id)); return out; }

// ---------- operations on existing units ----------
async function unitOpForm(kind, route) {
  const q = route.query;
  const from = OPS[kind].from;
  const chosen = new Map();
  const pre = (q.get("units") ?? "").split(",").filter(Boolean);
  for (const id of pre) { try { const { unit } = await books("GET", `units/${id}`); if (from.includes(unit.state)) chosen.set(unit.id, unit); } catch { /* gone */ } }
  let siteFilter = q.get("site") ?? (chosen.size ? [...chosen.values()][0].siteId : "");
  let text = "";
  const pickerBox = h("div", { class: "stack tight" });
  const chosenBox = h("div", {});

  const drawChosen = () => {
    chosenBox.replaceChildren(chosen.size
      ? h("div", { class: "list" }, [...chosen.values()].map((u) => h("div", { class: "list-item" },
        photo(S.maps.mdl.get(u.modelId)?.photo, { cls: "ic", ic: S.maps.cls.get(u.classId)?.icon || "box" }),
        h("span", { class: "grow" }, h("div", { class: "t1" }, mdlName(u.modelId)), h("div", { class: "t2" }, h("span", { class: "inv" }, u.invNo), ` · ${siteName(u.siteId)}`)),
        badge(u.state), h("button", { class: "icon-btn", type: "button", title: t("ui.remove"), onclick: () => { chosen.delete(u.id); drawChosen(); drawPicker(); drawSummary(); } }, icon("x", "sm")))))
      : h("p", { class: "muted small" }, t("opf.noneChosen")));
    drawSummary();
  };
  const drawPicker = async () => {
    const params = new URLSearchParams({ state: from.join(","), limit: "300" });
    if (siteFilter) params.set("site", siteFilter);
    if (text) params.set("q", text);
    const { items, total } = await books("GET", `units?${params}`);
    const list = items.filter((u) => inScope(u.siteId));
    pickerBox.replaceChildren(
      h("div", { class: "row" },
        h("div", { style: "flex:1;min-width:180px" }, select("site", [["", t("units.allSites")], ...siteOptions(inScopeSite)], siteFilter, { onchange: (e) => { siteFilter = e.target.value; drawPicker(); } })),
        h("div", { style: "flex:2;min-width:200px" }, h("input", { type: "search", value: text, placeholder: t("units.searchPh"), onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); text = e.target.value.trim(); drawPicker(); } } }))),
      list.length ? h("div", { class: "picker" }, h("table", { class: "t" }, h("tbody", {}, list.map((u) => {
        const on = chosen.has(u.id);
        return h("tr", { class: `link${on ? " sel" : ""}`, onclick: () => { on ? chosen.delete(u.id) : chosen.set(u.id, u); drawChosen(); drawPicker(); } },
          h("td", { class: "chk" }, h("input", { type: "checkbox", checked: on, tabindex: -1 })),
          h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", {}, mdlName(u.modelId)), h("td", { class: "small muted" }, siteName(u.siteId)), h("td", {}, badge(u.state)));
      })))) : h("p", { class: "muted small" }, t("opf.noEligible", { states: from.map((s) => t(`state.${s}`)).join(", ") })),
      total > items.length ? h("p", { class: "tiny faint" }, t("units.more", { n: items.length, total })) : null);
  };

  const set = S.boot.settings;
  const parts = [];
  const val = {};
  const note = h("textarea", { rows: 2, placeholder: t(`ph.note.${kind}`) });
  const photos = photosInput({ required: P(kind, "photo") });
  const docNo = h("input", { placeholder: t("ph.docNo") });
  if (kind === "transfer") {
    const to = select("to", [["", t("ui.choose")], ...siteOptions()], q.get("to") ?? "", { required: true, onchange: () => drawSummary() });
    const reason = select("reason", [["", "—"], ...reasonOptions("transfer")], "");
    const carrier = h("input", { placeholder: t("ph.carrier") });
    const vehicle = h("input", { placeholder: t("ph.vehicle") });
    const expected = h("input", { type: "date" });
    Object.assign(val, { to, reason, carrier, vehicle, expected });
    parts.push(field(t("opf.toSite"), to, { req: true }), field(t("op.reason"), reason, { req: P(kind, "reason") }), field(t("opf.carrier"), carrier, { req: P(kind, "carrier") }), field(t("opf.vehicle"), vehicle, { req: P(kind, "vehicle") }), field(t("opf.expected"), expected, { req: P(kind, "expectedAt") }), field(t("op.docNo"), docNo, { req: P(kind, "docNo") }));
  } else if (kind === "assign") {
    const holder = select("holder", [["__keep", t("opf.keep")], ["", t("unit.noHolder")], ...S.boot.employees.filter((e) => e.active).map((e) => [e.id, `${e.name}${e.position ? ` · ${e.position}` : ""}`])], "__keep");
    const room = select("room", [["__keep", t("opf.keep")], ["", t("rcv.noRoom")]], "__keep");
    const fillRooms = () => {
      const sites = new Set([...chosen.values()].map((u) => u.siteId));
      room.replaceChildren(...[["__keep", t("opf.keep")], ["", t("rcv.noRoom")], ...(sites.size === 1 ? S.boot.rooms.filter((r) => sites.has(r.siteId)).map((r) => [r.id, L(r.name)]) : [])].map(([v, l]) => h("option", { value: v }, l)));
    };
    val.fillRooms = fillRooms;
    Object.assign(val, { holder, room });
    parts.push(field(t("unit.holder"), holder, { req: P(kind, "holder"), hint: t("opf.holderHint") }), field(t("unit.room"), room, { req: P(kind, "room"), hint: t("opf.roomHint") }));
  } else if (kind === "commission") {
    const room = select("room", [["", t("rcv.noRoom")]], "");
    val.fillRooms = () => {
      const sites = new Set([...chosen.values()].map((u) => u.siteId));
      const cur = room.value;
      room.replaceChildren(...[["", t("rcv.noRoom")], ...(sites.size === 1 ? S.boot.rooms.filter((r) => sites.has(r.siteId)).map((r) => [r.id, L(r.name)]) : [])].map(([v, l]) => h("option", { value: v, selected: v === cur }, l)));
    };
    val.room = room;
    parts.push(field(t("unit.room"), room, { req: P(kind, "room"), hint: t("opf.commissionRoomHint") }));
  } else if (kind === "repair") {
    const vendor = h("input", { placeholder: t("ph.vendor"), list: "vendors" });
    const reason = select("reason", [["", "—"], ...reasonOptions("repair")], "fault");
    const expected = h("input", { type: "date" });
    Object.assign(val, { vendor, reason, expected });
    parts.push(field(t("op.reason"), reason, { req: P(kind, "reason") }), field(t("opf.vendor"), vendor, { req: P(kind, "vendor") }), field(t("opf.repairUntil"), expected, { req: P(kind, "expectedAt") }));
  } else if (kind === "repair_done" || kind === "service") {
    const vendor = h("input", { placeholder: t("ph.vendor"), list: "vendors" });
    const cost = moneyInput(null, set.currency);
    Object.assign(val, { vendor, cost });
    if (kind === "service") {
      const reason = select("reason", [["", "—"], ...reasonOptions("service")], "planned");
      const at = h("input", { type: "date", value: isoDate(Date.now()) });
      const meter = h("input", { type: "number", min: 0, placeholder: t("ph.meter") });
      const nextAt = h("input", { type: "date" });
      // Parts and materials used: name, quantity, price of one.
      const lines = [];
      const linesBox = h("div", { class: "stack tight" });
      const drawLines = () => linesBox.replaceChildren(...lines.map((l, i) => h("div", { class: "row nowrap" }, l.name, l.qty, l.cost.el, h("button", { type: "button", class: "icon-btn", title: t("ui.remove"), onclick: () => { lines.splice(i, 1); drawLines(); } }, icon("x", "sm")))),
        h("button", { type: "button", class: "btn sm", onclick: () => { lines.push({ name: h("input", { placeholder: t("ph.part"), style: "flex:2" }), qty: h("input", { type: "number", min: 0, step: "any", value: 1, style: "width:80px" }), cost: moneyInput(null, set.currency) }); drawLines(); } }, icon("plus", "sm"), t("opf.addPart")));
      drawLines();
      Object.assign(val, { reason, at, meter, nextAt, lines });
      parts.push(field(t("opf.serviceType"), reason, { req: P(kind, "reason") }), field(t("opf.serviceDate"), at), field(t("opf.meter"), meter, { hint: t("opf.meterHint") }), field(t("opf.nextAt"), nextAt, { hint: t("opf.nextAtHint") }),
        field(t("opf.parts"), linesBox, { wide: true, hint: t("opf.partsHint") }));
    } else {
      let st = "in_service";
      const seg = h("div", { class: "seg" });
      const draw = () => seg.replaceChildren(...["in_service", "in_stock"].map((s) => h("button", { type: "button", class: s === st ? "on" : "", onclick: () => { st = s; draw(); drawSummary(); } }, t(`state.${s}`))));
      draw();
      val.state = () => st;
      parts.push(field(t("opf.afterRepair"), seg));
    }
    parts.push(field(t("opf.vendor"), vendor, { req: P(kind, "vendor") }), field(t("opf.costTotal"), cost.el, { req: P(kind, "cost") }));
  } else if (kind === "dispose") {
    const reason = select("reason", [["", t("ui.choose")], ...reasonOptions("dispose")], "", { required: true });
    Object.assign(val, { reason });
    parts.push(field(t("op.reason"), reason, { req: true }), field(t("op.docNo"), docNo, { req: P(kind, "docNo"), hint: t("opf.disposeDocHint") }));
  }
  if (kind === "commission") parts.push(h("p", { class: "small muted wide" }, t("opf.commissionHint")));
  parts.push(field(t("op.note"), note, { wide: true, req: P(kind, "note") }));
  parts.push(field(t("op.photos"), photos.el, { wide: true, req: P(kind, "photo"), hint: t(kind === "dispose" ? "opf.disposePhotoHint" : P(kind, "photo") ? "opf.photoReq" : "opf.photoHint") }));

  const summary = h("div", { class: "result" });
  const drawSummary = () => {
    val.fillRooms?.();
    const n = chosen.size;
    const to = kind === "repair_done" ? val.state() : kind === "dispose" && !set.disposeNeedsApproval ? "disposed" : TO[kind];
    const tx = !n ? t("opf.chooseUnits")
      : kind === "transfer" ? t(set.transferNeedsAccept ? "opf.sumTransfer" : "opf.sumTransferNow", { n: tn("n.units", n), site: siteName(val.to.value) })
      : kind === "dispose" ? t(set.disposeNeedsApproval ? "opf.sumDispose" : "opf.sumDisposeNow", { n: tn("n.units", n) })
      : to ? t("opf.sumState", { n: tn("n.units", n), state: t(`state.${to}`) })
      : t(`opf.sum.${kind}`, { n: tn("n.units", n) });
    summary.replaceChildren(icon(n ? "check" : "alert"), h("span", {}, tx));
  };

  const run = async () => {
    needPhotos(kind, photos);
    const b = { kind, unitIds: [...chosen.keys()], note: note.value, docNo: docNo.value };
    if (kind === "transfer") Object.assign(b, { toSiteId: val.to.value, reason: val.reason.value || null, carrier: val.carrier.value, vehicle: val.vehicle.value, expectedAt: val.expected.value || null });
    if (kind === "commission" && val.room.value) b.roomId = val.room.value;
    if (kind === "assign") { if (val.holder.value !== "__keep") b.holderId = val.holder.value || null; if (val.room.value !== "__keep") b.roomId = val.room.value || null; }
    if (kind === "repair") Object.assign(b, { vendor: val.vendor.value, reason: val.reason.value || null, expectedAt: val.expected.value || null });
    if (kind === "repair_done") Object.assign(b, { vendor: val.vendor.value, cost: val.cost.value(), state: val.state() });
    if (kind === "service") Object.assign(b, { vendor: val.vendor.value, cost: val.cost.value(), reason: val.reason.value || null, at: val.at.value || null, meter: val.meter.value || null, nextAt: val.nextAt.value || null,
      parts: val.lines.map((l) => ({ name: l.name.value, qty: l.qty.value, cost: l.cost.value() })).filter((p) => p.name.trim()) });
    if (kind === "dispose") b.reason = val.reason.value;
    b.photos = await photos.value();
    return books("POST", "ops", b);
  };

  drawChosen();
  drawPicker();
  const vendors = ["repair", "repair_done", "service"].includes(kind) ? await (await import("./service.js")).vendorList() : null;
  return h("div", { class: "stack" }, vendors,
    h("div", { class: "card stack" }, h("div", { class: "card-head", style: "margin:0" }, h("h2", {}, t("opf.units")), h("span", { class: "small muted" }, t("opf.eligible", { states: from.map((s) => t(`state.${s}`)).join(", ") }))),
      chosenBox, h("details", { open: !chosen.size || null }, h("summary", { class: "btn sm", style: "list-style:none;display:inline-flex" }, icon("plus", "sm"), t("opf.add")), h("div", { style: "margin-top:10px" }, pickerBox))),
    parts.length ? h("div", { class: "card stack" }, h("h2", {}, t("opf.details")), h("div", { class: "form-grid" }, parts)) : null,
    kind === "dispose" && set.disposeNeedsApproval ? h("div", { class: "note warn" }, icon("shield", "sm"), t(set.disposeFourEyes ? "opf.disposeFourEyes" : "opf.disposeApproval")) : null,
    kind === "transfer" && set.transferNeedsAccept ? h("div", { class: "note" }, icon("truck", "sm"), t("opf.transferHint")) : null,
    submitBar(t(`opf.submit.${kind}`), run, summary));
}

// ---------- audit ----------
function auditForm(route) {
  const site = select("site", [["", t("ui.choose")], ...siteOptions(inScopeSite)], route.query.get("site") ?? "", { required: true });
  const note = h("textarea", { rows: 2, placeholder: t("ph.note.audit") });
  const summary = h("div", { class: "result" }, icon("list"), t("aud.summary"));
  return h("div", { class: "stack" },
    h("div", { class: "card stack" }, h("div", { class: "form-grid" }, field(t("unit.site"), site, { req: true }), field(t("op.note"), note, { wide: true }))),
    h("div", { class: "note" }, icon("scan", "sm"), t("aud.how")),
    submitBar(t("opf.submit.audit"), () => books("POST", "ops", { kind: "audit", siteId: site.value, note: note.value }), summary));
}
void fmtNum; void l10nInput;
