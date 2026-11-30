// Structure: the class tree (fields are inherited down the tree), models of each class, and the model page.
import { h, icon, field, select, l10nInput, moneyInput, formDialog, confirmDialog, toast, empty, fact, moneyEl, badge, fmtNum, ICONS } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books, photo, upload } from "../api.js";
import { S, can, go, act, loadBoot, clsPath, classOptions, siteName, mdlName } from "../state.js";
import { FIELD_TYPES } from "/shared/model.js";
import { fieldsOf, exampleOf, pathOf, subtree } from "/shared/tree.js";
import { specInput } from "./units.js";

const CLASS_ICONS = ["box", "shelf", "snow", "receipt", "scan", "scale", "card", "monitor", "printer", "wifi", "phone", "camera", "shield", "truck", "bolt", "wind", "sun", "chair", "cart", "tool", "folder", "tag"];

export async function catalog(route) {
  const [selId] = route.params;
  const counts = (await books("GET", "dashboard")).byClass;
  const sel = S.maps.cls.get(selId) ?? null;
  const edit = can("catalog");
  const open = new Set(sel ? pathOf(S.boot.classes, sel.id, S.ix).map((c) => c.id) : []);
  const total = (id) => [...subtree(S.boot.classes, id, S.ix)].reduce((a, x) => a + (counts[x]?.total ?? 0), 0);

  const tree = h("div", { class: "tree" });
  const drawTree = () => {
    const rows = [];
    const walk = (parent, depth) => {
      for (const c of S.ix.kids.get(parent) ?? []) {
        const kids = S.ix.kids.get(c.id) ?? [];
        rows.push(h("a", { class: `tree-row${c.id === selId ? " on" : ""}`, href: `#/catalog/${c.id}`, style: `padding-left:${8 + depth * 16}px` },
          h("span", { class: "tw", onclick: (e) => { if (!kids.length) return; e.preventDefault(); open.has(c.id) ? open.delete(c.id) : open.add(c.id); drawTree(); } }, kids.length ? icon(open.has(c.id) ? "chevronD" : "chevronR", "sm") : ""),
          icon(c.icon || "box", "sm"), h("span", { class: "ellipsis" }, L(c.name)), c.pinned ? icon("star", "sm") : null, h("span", { class: "n" }, fmtNum(total(c.id)))));
        if (open.has(c.id)) walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    tree.replaceChildren(...rows);
  };
  drawTree();

  const side = h("div", { class: "card stack tight", style: "position:sticky;top:calc(var(--topbar) + 16px)" },
    h("div", { class: "row", style: "justify-content:space-between" }, h("h2", {}, t("cat.classes")), edit ? h("button", { class: "btn sm", onclick: () => classDialog(null, null) }, icon("plus", "sm"), t("cat.addRoot")) : null),
    S.boot.classes.length ? tree : empty("layers", t("cat.noClasses"), t("cat.noClassesText")),
    h("p", { class: "tiny faint" }, t("cat.spine")));

  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.catalog")), h("p", { class: "sub" }, t("cat.sub", { c: S.boot.classes.length, m: S.boot.models.length })))),
    h("div", { class: "cols-2-1", style: "grid-template-columns:minmax(260px,340px) minmax(0,1fr)" }, side, sel ? classPanel(sel, edit, counts) : overview(edit)));
}

function overview(edit) {
  return h("div", { class: "stack" },
    h("div", { class: "card stack" }, h("h2", {}, t("cat.howTitle")),
      h("div", { class: "flow" }, h("span", { class: "badge accent" }, t("cat.class")), icon("arrowR"), h("span", { class: "badge accent" }, t("cat.model")), icon("arrowR"), h("span", { class: "badge accent" }, t("cat.unit"))),
      h("p", { class: "muted" }, t("cat.how1")), h("p", { class: "muted" }, t("cat.how2")), h("p", { class: "muted" }, t("cat.how3"))),
    modelsCard(null, edit));
}

function classPanel(c, edit, counts) {
  const own = c.fields ?? [];
  const inherited = fieldsOf(S.boot.classes, c.id, S.ix).filter((f) => f.from !== c.id);
  const kids = S.ix.kids.get(c.id) ?? [];
  return h("div", { class: "stack" },
    h("div", { class: "card stack" },
      h("div", { class: "crumbs", style: "margin:0" }, pathOf(S.boot.classes, c.id, S.ix).map((p, i, a) => [h("a", { href: `#/catalog/${p.id}` }, L(p.name)), i < a.length - 1 ? h("span", { class: "sep" }, "›") : null])),
      h("div", { class: "row", style: "justify-content:space-between" },
        h("div", { class: "row" }, h("span", { class: "tile", style: "padding:0;border:0;box-shadow:none;cursor:default" }, h("span", { class: "name" }, h("span", { class: "ic" }, icon(c.icon || "box")))),
          h("div", {}, h("h2", {}, L(c.name)), h("div", { class: "small muted" }, [c.code, tn("n.units", counts[c.id]?.total ?? 0), c.serviceDays ? t("cat.serviceEvery", { n: c.serviceDays }) : null].filter(Boolean).join(" · ")))),
        edit ? h("div", { class: "row" },
          h("button", { class: `btn sm${c.pinned ? " primary" : ""}`, title: t("cat.pinHint"), onclick: async () => { await act(() => books("PATCH", `classes/${c.id}`, { pinned: !c.pinned }), c.pinned ? t("cat.unpinned") : t("cat.pinned")); await loadBoot(); go(location.hash); } }, icon("star", "sm"), c.pinned ? t("cat.unpin") : t("cat.pin")),
          h("button", { class: "btn sm", onclick: () => classDialog(c, c.parent) }, icon("edit", "sm"), t("ui.edit")),
          h("button", { class: "btn sm", onclick: () => classDialog(null, c.id) }, icon("plus", "sm"), t("cat.addChild")),
          h("button", { class: "btn sm ghost danger-ghost", title: t("ui.delete"), onclick: async () => {
            if (!(await confirmDialog(t("cat.deleteQ", { name: L(c.name) }), { danger: true, ok: t("ui.delete") }))) return;
            if (await act(() => books("DELETE", `classes/${c.id}`), t("ui.deleted"))) { await loadBoot(); go(c.parent ? `#/catalog/${c.parent}` : "#/catalog"); }
          } }, icon("trash", "sm"))) : null),
      c.example ? h("div", { class: "note" }, icon("tag", "sm"), h("span", {}, t("cat.exampleIs"), " ", h("i", {}, L(c.example)))) : null,
      kids.length ? h("div", { class: "chips" }, kids.map((k) => h("a", { class: "chip", href: `#/catalog/${k.id}` }, icon(k.icon || "box", "sm"), L(k.name)))) : null),
    h("div", { class: "card stack" },
      h("div", { class: "card-head", style: "margin:0" }, h("div", {}, h("h2", {}, t("cat.fields")), h("div", { class: "sub" }, t("cat.fieldsHint")))),
      inherited.length ? h("div", { class: "stack tight" }, h("div", { class: "small muted" }, t("cat.inherited")),
        h("div", { class: "chips" }, inherited.map((f) => h("span", { class: "chip", title: clsPath(f.from) }, L(f.label), h("span", { class: "n" }, `${t(`fld.type.${f.type}`)} · ${t(`fld.level.${f.level}`)}`))))) : null,
      own.length ? h("div", { class: "chips" }, own.map((f) => h("span", { class: "chip on" }, L(f.label), h("span", { class: "n" }, `${t(`fld.type.${f.type}`)} · ${t(`fld.level.${f.level}`)}${f.required ? " · *" : ""}`))))
        : h("p", { class: "small muted" }, t("cat.noOwnFields")),
      edit ? h("div", {}, h("button", { class: "btn sm", onclick: () => fieldsDialog(c) }, icon("edit", "sm"), t("cat.editFields"))) : null),
    modelsCard(c, edit));
}

function modelsCard(c, edit) {
  const ids = c ? subtree(S.boot.classes, c.id, S.ix) : null;
  const models = S.boot.models.filter((m) => !ids || ids.has(m.classId)).sort((a, b) => L(a.name).localeCompare(L(b.name)));
  return h("div", { class: "card flush" },
    h("div", { class: "card-head" }, h("div", {}, h("h2", {}, c ? t("cat.modelsOf", { name: L(c.name) }) : t("cat.allModels")), h("div", { class: "sub" }, tn("n.models", models.length))),
      edit && S.boot.classes.length ? h("button", { class: "btn sm primary", onclick: () => modelDialog(null, c?.id) }, icon("plus", "sm"), t("cat.newModel")) : null),
    models.length ? h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("cat.model")), h("th", {}, t("unit.class")), h("th", {}, t("cat.maker")), h("th", {}, t("cat.dims")), h("th", { class: "right" }, t("cat.price")))),
      h("tbody", {}, models.map((m) => h("tr", { class: "link", onclick: () => go(`#/models/${m.id}`) },
        h("td", {}, h("div", { class: "cell-main" }, photo(m.photo, { cls: "thumb", ic: S.maps.cls.get(m.classId)?.icon || "box" }), h("span", { class: "t1" }, L(m.name)))),
        h("td", { class: "small muted" }, L(S.maps.cls.get(m.classId)?.name)),
        h("td", { class: "small" }, [m.maker, m.sku].filter(Boolean).join(" · ") || "—"),
        h("td", { class: "small muted nowrap" }, m.dims?.w ? `${m.dims.w}×${m.dims.d ?? "?"}${m.dims.h ? `×${m.dims.h}` : ""} ${t("ui.cm")}` : "—"),
        h("td", { class: "right" }, moneyEl(m.price)))))))
      : h("div", { style: "padding:0 var(--pad) var(--pad)" }, empty("box", t("cat.noModels"), c ? t("cat.noModelsText", { ex: L(exampleOf(S.boot.classes, c.id, S.ix)) || "—" }) : t("cat.noModelsAny"))));
}

async function classDialog(c, parent) {
  const name = l10nInput(c?.name, { placeholder: t("ph.className"), required: true });
  const par = select("parent", classOptions({ empty: t("cat.root") }).filter(([id]) => !c || !subtree(S.boot.classes, c.id, S.ix).has(id)), c?.parent ?? parent ?? "");
  const code = h("input", { value: c?.code ?? "", maxlength: 8, placeholder: t("ph.classCode") });
  const ex = l10nInput(c?.example, { placeholder: t("ph.classExample") });
  const svc = h("input", { type: "number", min: 0, value: c?.serviceDays ?? "", placeholder: t("ph.serviceDays", { n: S.boot.settings.serviceDays }) });
  const life = h("input", { type: "number", min: 0, step: "0.5", value: c?.lifeYears ?? "", placeholder: String(S.boot.settings.depreciation?.lifeYears ?? 5) });
  let ic = c?.icon || "box";
  const icons = h("div", { class: "chips" });
  const drawIcons = () => icons.replaceChildren(...CLASS_ICONS.filter((x) => ICONS.includes(x)).map((x) => h("button", { type: "button", class: `chip${x === ic ? " on" : ""}`, style: "padding:0 8px", onclick: () => { ic = x; drawIcons(); } }, icon(x, "sm"))));
  drawIcons();
  const r = await formDialog(c ? t("cat.editClass") : t("cat.newClass"), h("div", { class: "form-grid" },
    field(t("ui.name"), name.el, { req: true, wide: true }),
    field(t("cat.parent"), par, { hint: t("cat.parentHint") }), field(t("cat.code"), code, { hint: t("cat.codeHint") }),
    field(t("cat.example"), ex.el, { wide: true, hint: t("cat.exampleHint") }),
    field(t("cat.serviceDays"), svc, { hint: t("cat.serviceDaysHint") }),
    field(t("cat.life"), life, { hint: t("cat.lifeHint") }),
    field(t("cat.icon"), icons, { wide: true })),
  () => books(c ? "PATCH" : "POST", c ? `classes/${c.id}` : "classes", { name: name.value(), parent: par.value || null, code: code.value, example: ex.value(), serviceDays: svc.value || null, lifeYears: life.value || null, icon: ic }), { wide: true });
  if (r) { toast(t("ui.saved")); await loadBoot(); go(`#/catalog/${r.id}`); }
}

async function fieldsDialog(c) {
  const rows = (c.fields ?? []).map((f) => ({ ...f }));
  const box = h("div", { class: "fields-ed" });
  const draw = () => box.replaceChildren(
    h("div", { class: "field-row small muted" }, h("span", {}, t("fld.label")), h("span", {}, t("fld.type")), h("span", {}, t("fld.level")), h("span", {}, t("fld.options")), h("span", {})),
    ...rows.map((f, i) => {
      const label = l10nInput(f.label, { placeholder: t("ph.fieldLabel") });
      label.input.addEventListener("input", () => { f.label = label.value(); });
      label.el.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { f.label = label.value(); }));
      return h("div", { class: "field-row" }, label.el,
        select("type", FIELD_TYPES.map((x) => [x, t(`fld.type.${x}`)]), f.type, { onchange: (e) => { f.type = e.target.value; draw(); } }),
        select("level", [["model", t("fld.level.model")], ["unit", t("fld.level.unit")]], f.level, { onchange: (e) => { f.level = e.target.value; } }),
        f.type === "select" ? h("input", { value: (f.options ?? []).join(", "), placeholder: t("ph.fieldOptions"), oninput: (e) => { f.options = e.target.value.split(",").map((x) => x.trim()).filter(Boolean); } })
          : h("label", { class: "check small" }, h("input", { type: "checkbox", checked: f.required, onchange: (e) => { f.required = e.target.checked; } }), t("fld.required")),
        h("button", { type: "button", class: "icon-btn", title: t("ui.remove"), onclick: () => { rows.splice(i, 1); draw(); } }, icon("x", "sm")));
    }),
    h("div", {}, h("button", { type: "button", class: "btn sm", onclick: () => { rows.push({ key: `f${Date.now().toString(36)}`, label: {}, type: "text", level: "model" }); draw(); } }, icon("plus", "sm"), t("fld.add"))));
  draw();
  const r = await formDialog(t("cat.fieldsOf", { name: L(c.name) }), h("div", { class: "stack" }, h("p", { class: "small muted" }, t("fld.levelHint")), box),
    () => books("PATCH", `classes/${c.id}`, { fields: rows }), { wide: true });
  if (r) { toast(t("ui.saved")); await loadBoot(); go(location.hash); }
}

/** Model editor; the name placeholder comes from the class's example. */
export async function modelDialog(m, classId) {
  const cls = select("class", classOptions(), m?.classId ?? classId ?? "", { required: true });
  const exFor = () => exampleOf(S.boot.classes, cls.value, S.ix);
  const name = l10nInput(m?.name, { placeholder: exFor() ?? t("ph.modelName"), required: true });
  const maker = h("input", { value: m?.maker ?? "", placeholder: t("ph.maker") });
  const sku = h("input", { value: m?.sku ?? "", placeholder: t("ph.sku") });
  const w = h("input", { type: "number", min: 0, value: m?.dims?.w ?? "", placeholder: t("cat.w") });
  const d = h("input", { type: "number", min: 0, value: m?.dims?.d ?? "", placeholder: t("cat.d") });
  const hh = h("input", { type: "number", min: 0, value: m?.dims?.h ?? "", placeholder: t("cat.h") });
  const price = moneyInput(m?.price, S.boot.settings.currency);
  const svc = h("input", { type: "number", min: 0, value: m?.serviceDays ?? "" });
  const life = h("input", { type: "number", min: 0, value: m?.lifeYears ?? "", placeholder: "5" });
  const file = h("input", { type: "file", accept: "image/*" });
  const specBox = h("div", { class: "form-grid wide" });
  let specs = [];
  const drawSpecs = () => {
    specs = cls.value ? fieldsOf(S.boot.classes, cls.value, S.ix).filter((f) => f.level === "model").map((f) => [f, specInput(f, m?.specs?.[f.key])]) : [];
    specBox.replaceChildren(...specs.map(([f, i]) => field(L(f.label), i.el, { req: f.required })));
    const ex = exFor();
    name.input.placeholder = ex ? L(ex) : t("ph.modelName");
    svcHint.textContent = t("cat.svcInherit", { n: inheritedSvc() });
  };
  const inheritedSvc = () => { const p = pathOf(S.boot.classes, cls.value, S.ix); for (let i = p.length - 1; i >= 0; i--) if (p[i].serviceDays) return p[i].serviceDays; return S.boot.settings.serviceDays; };
  const svcHint = h("span", {});
  cls.addEventListener("change", drawSpecs);
  drawSpecs();
  const r = await formDialog(m ? t("cat.editModel") : t("cat.newModel"), h("div", { class: "form-grid" },
    field(t("unit.class"), cls, { req: true }), field(t("ui.name"), name.el, { req: true }),
    field(t("cat.maker"), maker), field(t("cat.sku"), sku),
    field(t("cat.dimsCm"), h("div", { class: "row nowrap" }, w, d, hh), { hint: t("cat.dimsHint") }),
    field(t("cat.price"), price.el, { hint: t("cat.priceHint") }),
    field(t("cat.serviceDays"), svc, { hint: svcHint }), field(t("cat.life"), life),
    h("div", { class: "wide stack tight" }, h("div", { class: "small strong" }, t("cat.modelSpecs")), specBox),
    field(t("unit.photo"), file, { wide: true })), async () => {
    const b = { classId: cls.value, name: name.value(), maker: maker.value, sku: sku.value, dims: { w: w.value, d: d.value, h: hh.value }, price: price.value(), serviceDays: svc.value || null, lifeYears: life.value || null,
      specs: Object.fromEntries(specs.map(([f, i]) => [f.key, i.value()])) };
    if (file.files[0]) b.photo = await upload(file.files[0]);
    return books(m ? "PATCH" : "POST", m ? `models/${m.id}` : "models", b);
  }, { wide: true });
  if (r) { toast(t("ui.saved")); await loadBoot(); go(`#/models/${r.id}`); }
}

export async function model(route) {
  const [id] = route.params;
  const m = S.maps.mdl.get(id);
  if (!m) throw Object.assign(new Error(), { code: "err.notFound" });
  const { items, total } = await books("GET", `units?model=${id}&all=1&limit=500`);
  const fields = fieldsOf(S.boot.classes, m.classId, S.ix);
  const edit = can("catalog");
  const bySite = {};
  for (const u of items) if (u.state !== "disposed") bySite[u.siteId] = (bySite[u.siteId] ?? 0) + 1;
  return h("div", { class: "page" },
    h("div", { class: "crumbs" }, h("a", { href: "#/catalog" }, t("nav.catalog")), h("span", { class: "sep" }, "›"), h("a", { href: `#/catalog/${m.classId}` }, clsPath(m.classId))),
    h("div", { class: "card" }, h("div", { class: "hero" },
      h("div", { class: "photo" }, photo(m.photo, { full: true, ic: S.maps.cls.get(m.classId)?.icon || "box" })),
      h("div", { class: "grow stack tight" }, h("h1", {}, L(m.name)), h("div", { class: "muted" }, [m.maker, m.sku].filter(Boolean).join(" · ")),
        h("div", { class: "row" },
          can("receive") ? h("a", { class: "btn primary sm", href: `#/ops/new/receive?model=${m.id}` }, icon("inbox", "sm"), t("cat.receiveThis")) : null,
          edit ? h("button", { class: "btn sm", onclick: () => modelDialog(m) }, icon("edit", "sm"), t("ui.edit")) : null,
          edit && !total ? h("button", { class: "btn sm ghost danger-ghost", onclick: async () => {
            if (!(await confirmDialog(t("cat.deleteModelQ"), { danger: true, ok: t("ui.delete") }))) return;
            if (await act(() => books("DELETE", `models/${m.id}`), t("ui.deleted"))) { await loadBoot(); go(`#/catalog/${m.classId}`); }
          } }, icon("trash", "sm"), t("ui.delete")) : null)))),
    h("div", { class: "cols-2-1" },
      h("div", { class: "stack" },
        h("div", { class: "card" }, h("div", { class: "facts" },
          fact(t("cat.dims"), m.dims?.w ? `${m.dims.w} × ${m.dims.d ?? "?"} × ${m.dims.h ?? "?"} ${t("ui.cm")}` : "—"),
          fact(t("cat.price"), moneyEl(m.price)), fact(t("cat.serviceDays"), m.serviceDays ?? "—"), fact(t("cat.life"), m.lifeYears ?? "—"),
          ...fields.filter((f) => f.level === "model").map((f) => fact(L(f.label), f.type === "bool" ? (m.specs?.[f.key] ? t("ui.yes") : t("ui.no")) : m.specs?.[f.key] || "—")))),
        h("div", { class: "card flush" }, h("div", { class: "card-head" }, h("h2", {}, t("cat.unitsOf")), h("span", { class: "small muted" }, tn("n.units", total))),
          items.length ? h("div", { class: "table-wrap" }, h("table", { class: "t" }, h("tbody", {}, items.map((u) => h("tr", { class: "link", onclick: () => go(`#/units/${u.id}`) },
            h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", { class: "small muted" }, u.serial || ""), h("td", {}, siteName(u.siteId)), h("td", {}, badge(u.state)))))))
            : h("p", { class: "muted small", style: "padding:0 var(--pad) var(--pad)" }, t("cat.noUnitsYet")))),
      h("div", { class: "stack" },
        h("div", { class: "card" }, h("h2", { style: "margin-bottom:10px" }, t("cat.whereAre")),
          Object.keys(bySite).length ? h("div", { class: "list" }, Object.entries(bySite).sort((a, b) => b[1] - a[1]).map(([sid, n]) => h("a", { class: "list-item", href: `#/units?model=${m.id}&site=${sid}` }, h("span", { class: "grow" }, siteName(sid)), h("b", { class: "num" }, fmtNum(n))))) : h("p", { class: "muted small" }, "—")),
        await kitSpecCard(m, edit))));
}

/** What the model is assembled from, and how many sets the stock can give now (per site). */
async function kitSpecCard(m, edit) {
  if (!m.kit?.length && !edit) return null;
  let can = null;
  if (m.kit?.length) {
    const { items } = await books("GET", "units?state=in_stock&limit=50000");
    const free = items.filter((u) => !u.mountedOn);
    const bySite = new Map();
    for (const u of free) { const k = `${u.siteId}|${u.modelId}`; bySite.set(k, (bySite.get(k) ?? 0) + 1); }
    const sites = [...new Set(free.map((u) => u.siteId))];
    can = sites.map((sid) => [sid, Math.min(...m.kit.map((k) => Math.floor((bySite.get(`${sid}|${k.modelId}`) ?? 0) / k.qty)))]).filter(([, n]) => n > 0);
  }
  return h("div", { class: "card stack" }, h("div", { class: "card-head", style: "margin:0" }, h("h2", {}, t("kit.spec")), h("span", { class: "grow" }), edit ? h("button", { class: "btn sm", onclick: () => kitDialog(m) }, icon("edit", "sm"), t("ui.edit")) : null),
    m.kit?.length ? h("div", { class: "list" }, m.kit.map((k) => h("a", { class: "list-item", href: `#/models/${k.modelId}` }, h("span", { class: "grow" }, mdlName(k.modelId)), h("b", {}, `× ${k.qty}`)))) : h("p", { class: "small muted" }, t("kit.specHint")),
    can ? h("div", { class: "small" }, can.length ? can.map(([sid, n]) => h("div", {}, t("kit.canAssemble", { n, site: siteName(sid) }))) : h("span", { class: "muted" }, t("kit.cannot"))) : null);
}

async function kitDialog(m) {
  const lines = (m.kit ?? []).map((k) => ({ ...k }));
  const box = h("div", { class: "stack tight" });
  const opts = S.boot.models.filter((x) => x.id !== m.id).sort((a, b) => L(a.name).localeCompare(L(b.name))).map((x) => [x.id, L(x.name)]);
  const draw = () => box.replaceChildren(...lines.map((l, i) => h("div", { class: "row nowrap" },
    select("m", opts, l.modelId, { onchange: (e) => { l.modelId = e.target.value; }, style: "flex:1" }),
    h("input", { type: "number", min: 1, value: l.qty, style: "width:80px", oninput: (e) => { l.qty = Number(e.target.value) || 1; } }),
    h("button", { type: "button", class: "icon-btn", onclick: () => { lines.splice(i, 1); draw(); } }, icon("x", "sm")))),
  h("button", { type: "button", class: "btn sm", onclick: () => { lines.push({ modelId: opts[0]?.[0], qty: 1 }); draw(); } }, icon("plus", "sm"), t("kit.addLine")));
  draw();
  const r = await formDialog(t("kit.spec"), h("div", { class: "stack" }, h("p", { class: "small muted" }, t("kit.specHint")), box), () => books("PATCH", `models/${m.id}`, { kit: lines.filter((l) => l.modelId) }), { wide: true });
  if (r) { await loadBoot(); go(`#/models/${m.id}`); }
}
