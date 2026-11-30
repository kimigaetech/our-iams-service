// Moving existing books in: a spreadsheet (XLSX or CSV) → columns matched to fields → a check of every row →
// the import, one receiving operation per site.
import { h, icon, field, select, empty, errText, toast, fmtNum } from "../ui.js";
import { t, L, lang } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, loadBoot } from "../state.js";
import { readSheets, writeXlsx, download } from "../xlsx.js";
import { refreshCounts } from "../app.js";

const TARGETS = ["invNo", "class", "model", "maker", "site", "room", "serial", "cost", "currency", "acquiredAt", "warrantyUntil", "state", "holder", "note"];
// Words a header may use for each field, in the three languages (lowercase, a part is enough).
const GUESS = {
  invNo: ["inv", "инв", "საინვ", "asset", "tag"], class: ["class", "category", "класс", "категор", "კლას", "კატეგ"],
  model: ["model", "name", "модел", "наимен", "назван", "მოდელ", "დასახ"], maker: ["maker", "brand", "manufact", "vendor", "производ", "бренд", "მწარმ", "ბრენდ"],
  site: ["site", "store", "location", "объект", "магазин", "склад", "ობიექტ", "მაღაზ"], room: ["room", "помещ", "ოთახ"],
  serial: ["serial", "s/n", "sn", "серийн", "сер.", "სერიულ"], cost: ["cost", "price", "value", "стоим", "цена", "ღირებ", "ფასი"],
  currency: ["currency", "валют", "ვალუტ"], acquiredAt: ["acquired", "purchase", "date", "приобр", "покуп", "дата", "შეძენ", "თარიღ"],
  warrantyUntil: ["warranty", "гарант", "გარანტ"], state: ["state", "status", "состоян", "статус", "მდგომ"],
  holder: ["holder", "employee", "responsible", "сотрудн", "ответств", "закреп", "თანამშრ"], note: ["note", "comment", "примеч", "коммент", "შენიშვ"],
};

export async function importPage() {
  if (!can("receive")) return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.forbidden")));
  const st = { sheets: null, sheet: 0, header: 0, map: {}, check: null };
  const body = h("div", { class: "stack" });
  const file = h("input", { type: "file", accept: ".xlsx,.csv,.tsv,.txt", onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    try { st.sheets = await readSheets(f); } catch (e) { return toast(t("imp.badFile"), true); }
    st.sheet = 0; st.header = 0; st.check = null;
    guess();
    draw();
  } });
  const unitFields = [...new Map(S.boot.classes.flatMap((c) => (c.fields ?? []).filter((x) => x.level === "unit").map((x) => [x.key, x]))).values()];
  const targets = [...TARGETS, ...unitFields.map((x) => `spec:${x.key}`)];
  const targetName = (k) => (k.startsWith("spec:") ? `${L(unitFields.find((x) => `spec:${x.key}` === k)?.label)} (${t("imp.spec")})` : t(`imp.f.${k}`));
  const rows = () => st.sheets?.[st.sheet]?.rows ?? [];
  const headers = () => (rows()[st.header] ?? []).map((x) => String(x ?? ""));
  function guess() {
    st.map = {};
    headers().forEach((hd, i) => {
      const n = hd.toLowerCase();
      for (const k of TARGETS) if (!(k in st.map) && GUESS[k].some((w) => n.includes(w))) { st.map[k] = i; break; }
      for (const x of unitFields) if (!(`spec:${x.key}` in st.map) && Object.values(x.label ?? {}).some((lab) => lab && n === String(lab).toLowerCase())) st.map[`spec:${x.key}`] = i;
    });
  }
  const mapped = () => rows().slice(st.header + 1).map((r) => {
    const o = { specs: {} };
    for (const [k, i] of Object.entries(st.map)) {
      if (i == null || i === "") continue;
      const v = r[i];
      if (v === "" || v == null) continue;
      if (k.startsWith("spec:")) o.specs[k.slice(5)] = String(v); else o[k] = v;
    }
    return o;
  }).filter((o) => Object.keys(o).length > 1 || Object.keys(o.specs).length);

  const opts = { createModels: false, createSites: false, createClasses: false };
  const docNo = h("input", { placeholder: t("ph.docNo") });
  const note = h("input", { placeholder: t("imp.notePh") });

  function draw() {
    if (!st.sheets) { body.replaceChildren(); return; }
    const hd = headers();
    const sheetSel = st.sheets.length > 1 ? field(t("imp.sheet"), select("sheet", st.sheets.map((s, i) => [i, `${s.name} (${s.rows.length})`]), st.sheet, { onchange: (e) => { st.sheet = Number(e.target.value); st.header = 0; guess(); draw(); } })) : null;
    const headerSel = field(t("imp.header"), select("header", rows().slice(0, 10).map((r, i) => [i, `${i + 1}: ${r.slice(0, 4).join(" · ").slice(0, 60)}`]), st.header, { onchange: (e) => { st.header = Number(e.target.value); guess(); draw(); } }));
    const colOpts = [["", t("imp.skip")], ...hd.map((x, i) => [i, `${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ""} · ${x || "—"}`])];
    const mapGrid = h("div", { class: "form-grid" }, targets.map((k) => field(targetName(k), select(k, colOpts, st.map[k] ?? "", { onchange: (e) => { st.map[k] = e.target.value === "" ? undefined : Number(e.target.value); st.check = null; drawCheck(); } }), { req: k === "model" || k === "site", hint: k === "class" ? t("imp.classHint") : k === "invNo" ? t("imp.invHint") : k === "state" ? t("imp.stateHint") : null })));
    const chk = (k, perm) => (can(perm) ? h("label", { class: "check" }, h("input", { type: "checkbox", checked: opts[k], onchange: (e) => { opts[k] = e.target.checked; st.check = null; drawCheck(); } }), h("span", {}, t(`imp.${k}`), h("small", {}, t(`imp.${k}.d`)))) : null);
    const sample = mapped().slice(0, 5);
    body.replaceChildren(
      h("div", { class: "card stack" }, h("h2", {}, t("imp.step2")), h("div", { class: "form-grid" }, sheetSel, headerSel), mapGrid),
      h("div", { class: "card stack" }, h("h2", {}, t("imp.preview", { n: fmtNum(mapped().length) })),
        h("div", { class: "table-wrap" }, h("table", { class: "t small" },
          h("thead", {}, h("tr", {}, Object.keys(st.map).filter((k) => st.map[k] != null).map((k) => h("th", {}, targetName(k))))),
          h("tbody", {}, sample.map((r) => h("tr", {}, Object.keys(st.map).filter((k) => st.map[k] != null).map((k) => h("td", {}, String(k.startsWith("spec:") ? r.specs[k.slice(5)] ?? "" : r[k] ?? ""))))))))),
      h("div", { class: "card stack" }, h("h2", {}, t("imp.step3")), chk("createModels", "catalog"), chk("createClasses", "catalog"), chk("createSites", "sites"),
        h("div", { class: "form-grid" }, field(t("op.docNo"), docNo), field(t("op.note"), note))),
      checkBox);
    drawCheck();
  }

  const checkBox = h("div", { class: "card stack" });
  function drawCheck() {
    const c = st.check;
    const run = async (dry) => {
      const r = await act(() => books("POST", "import/units", { rows: mapped(), options: opts, dryRun: dry, docNo: docNo.value, note: note.value }));
      if (!r) return;
      st.check = r;
      if (r.done) { await loadBoot(); await refreshCounts(); toast(t("imp.done", { n: fmtNum(r.total) })); }
      drawCheck();
    };
    const msg = (x) => x.map(([code, p]) => t(code, p)).join("; ");
    checkBox.replaceChildren(
      h("h2", {}, t("imp.step4")),
      !c ? h("p", { class: "small muted" }, t("imp.checkHint")) : c.done
        ? h("div", { class: "result" }, icon("check"), h("span", {}, t("imp.doneText", { n: fmtNum(c.total) }), " ", ...c.ops.map((o) => h("a", { href: `#/ops/${o.id}`, style: "margin-left:8px" }, `№ ${o.no}`))))
        : h("div", { class: "stack tight" },
          h("div", { class: `result${c.errors ? " bad" : ""}` }, icon(c.errors ? "alert" : "check"), h("span", {}, t("imp.checked", { ok: fmtNum(c.ok), bad: fmtNum(c.errors), warn: fmtNum(c.warnings) }),
            c.create.models || c.create.sites || c.create.classes ? h("span", { class: "small muted" }, " ", t("imp.willCreate", { m: c.create.models, s: c.create.sites, c: c.create.classes })) : null)),
          c.rows.length ? h("div", { class: "picker", style: "max-height:320px" }, h("table", { class: "t small" }, h("tbody", {}, c.rows.map((x) => h("tr", {},
            h("td", { class: "nowrap" }, t("imp.row", { n: x.row + st.header + 1 })),
            h("td", { style: "color:var(--bad)" }, msg(x.errors)), h("td", { style: "color:var(--warn)" }, msg(x.warnings))))))) : null),
      h("div", { class: "row", style: "justify-content:flex-end" },
        h("button", { class: "btn", onclick: () => run(true) }, icon("search", "sm"), t("imp.check")),
        c && !c.done && !c.errors ? h("button", { class: "btn primary", onclick: () => run(false) }, icon("upload", "sm"), t("imp.go", { n: fmtNum(c.total) })) : null,
        c?.done ? h("a", { class: "btn primary", href: "#/units" }, t("nav.units")) : null));
  }

  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("imp.title")), h("p", { class: "sub" }, t("imp.sub")))),
    h("div", { class: "card stack" }, h("h2", {}, t("imp.step1")), h("p", { class: "small muted" }, t("imp.step1Hint")),
      h("div", { class: "row" }, file, h("button", { class: "btn ghost", onclick: template }, icon("download", "sm"), t("imp.template")))),
    body);

  function template() {
    const head = TARGETS.map((k) => t(`imp.f.${k}`));
    const ex = S.boot.sites[0];
    const m = S.boot.models[0];
    const row = ["", m ? L(S.maps.cls.get(m.classId)?.name) : "Refrigeration › Freezers", m ? L(m.name) : "Liebherr GTL 6105", m?.maker ?? "Liebherr", ex?.code || (ex ? L(ex.name) : "TB01"), "", "LB-00123", 2450.5, S.boot.settings.currency, new Date(Date.UTC(2023, 2, 15)), new Date(Date.UTC(2026, 2, 15)), t("state.in_service"), "", ""];
    download(writeXlsx([{ name: t("imp.title"), rows: [head, row], widths: head.map(() => 20) }]), `import-template-${lang.ui}.xlsx`);
  }
}
void empty; void errText; void go;
