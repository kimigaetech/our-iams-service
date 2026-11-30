// Labels with a QR code (opens the unit in a phone camera) and an optional Code 128 barcode (handheld scanners):
// A4 sheets of 24 or 10 labels, or one label per page of a thermal printer. And the page a scanned label opens.
import { h, icon, select, empty, toast } from "../ui.js";
import { t, L } from "../i18n.js";
import { books } from "../api.js";
import { S, go, mdlName, siteName } from "../state.js";
import { qrSvg, code128Svg } from "/shared/qr.js";

export const LAYOUTS = {
  a4_24: { page: [210, 297], cols: 3, rows: 8, w: 70, h: 37.125 },
  a4_10: { page: [210, 297], cols: 2, rows: 5, w: 105, h: 59.4 },
  t58x40: { page: [58, 40], cols: 1, rows: 1, w: 58, h: 40 },
  t40x25: { page: [40, 25], cols: 1, rows: 1, w: 40, h: 25 },
};
const saved = () => { try { return { layout: "a4_24", qr: true, bar: false, org: true, model: true, site: false, ...JSON.parse(localStorage.getItem("iams.labels") ?? "{}") }; } catch { return { layout: "a4_24", qr: true, bar: false, org: true, model: true, site: false }; } };

/** The address a label's QR carries: our app with the unit's inventory number. */
export const labelUrl = (inv) => `${S.cfg?.appUrl ?? location.origin}/#/scan/${encodeURIComponent(inv)}`;

/** Opens the label page for these units. */
export function printLabels(ids) {
  sessionStorage.setItem("iams.labels.ids", JSON.stringify(ids));
  go("#/labels");
}

export async function labels(route) {
  const fromQuery = route.query.get("units")?.split(",").filter(Boolean);
  const ids = fromQuery ?? JSON.parse(sessionStorage.getItem("iams.labels.ids") ?? "[]");
  if (!ids.length) return h("div", { class: "page" }, empty("qr", t("lbl.none"), t("lbl.noneText"), h("a", { class: "btn", href: "#/units" }, t("nav.units"))));
  const { items } = await books("GET", `units?all=1&limit=5000&ids=${ids.join(",")}`);
  const units = items.sort((a, b) => a.invNo.localeCompare(b.invNo, undefined, { numeric: true }));
  const o = saved();
  const sheet = h("div", { class: "label-sheets" });
  const style = h("style");
  const skip = h("input", { type: "number", min: 0, max: 23, value: 0, style: "width:80px" });
  const draw = () => {
    localStorage.setItem("iams.labels", JSON.stringify(o));
    const L0 = LAYOUTS[o.layout];
    const per = L0.cols * L0.rows;
    const start = o.layout.startsWith("a4") ? Math.min(per - 1, Math.max(0, Number(skip.value) || 0)) : 0;
    style.textContent = `@page { size: ${L0.page[0]}mm ${L0.page[1]}mm; margin: 0; }
      .label-page { width: ${L0.page[0]}mm; height: ${L0.page[1]}mm; grid-template-columns: repeat(${L0.cols}, ${L0.w}mm); grid-auto-rows: ${L0.h}mm; }
      .label { --lh: ${L0.h}mm; }`;
    const cells = [...Array(start).fill(null), ...units];
    const pages = [];
    for (let i = 0; i < cells.length; i += per) pages.push(cells.slice(i, i + per));
    sheet.replaceChildren(...pages.map((p) => h("div", { class: `label-page ${o.layout}` }, p.map((u) => (u ? label(u, o, L0) : h("div", { class: "label empty" }))))));
  };
  const chk = (k, text) => h("label", { class: "check inline" }, h("input", { type: "checkbox", checked: o[k], onchange: (e) => { o[k] = e.target.checked; draw(); } }), h("span", {}, text));
  const layout = select("layout", Object.keys(LAYOUTS).map((k) => [k, t(`lbl.${k}`)]), o.layout, { onchange: (e) => { o.layout = e.target.value; draw(); } });
  skip.addEventListener("input", draw);
  draw();
  return h("div", { class: "page" },
    style,
    h("div", { class: "page-head no-print" }, h("div", {}, h("h1", {}, t("lbl.title")), h("p", { class: "sub" }, t("lbl.sub", { n: units.length }))),
      h("button", { class: "btn primary", onclick: () => { window.print(); void books("PUT", "prefs", { start: { ...(S.boot.prefs?.start ?? {}), labels: true } }).then((p) => { S.boot.prefs = p; }).catch(() => {}); } }, icon("print", "sm"), t("lbl.print"))),
    h("div", { class: "card stack no-print" },
      h("div", { class: "row" }, layout, chk("qr", t("lbl.qr")), chk("bar", t("lbl.bar")), chk("org", t("lbl.org")), chk("model", t("lbl.model")), chk("site", t("lbl.site")),
        h("label", { class: "row nowrap small" }, t("lbl.skip"), skip)),
      h("p", { class: "tiny faint" }, t("lbl.hint"))),
    sheet);
}

function label(u, o, L0) {
  const small = L0.h < 30;
  const qrBox = o.qr ? h("div", { class: "lb-qr", html: qrSvg(labelUrl(u.invNo), { ecl: "M", px: 2 }) }) : null;
  return h("div", { class: `label${small ? " small" : ""}` },
    qrBox,
    h("div", { class: "lb-text" },
      o.org ? h("div", { class: "lb-org" }, S.boot.settings.company?.legalName || S.me.name) : null,
      h("div", { class: "lb-inv" }, u.invNo),
      o.model ? h("div", { class: "lb-model" }, mdlName(u.modelId)) : null,
      o.site ? h("div", { class: "lb-site" }, siteName(u.siteId)) : null,
      o.bar ? h("div", { class: "lb-bar", html: code128Svg(u.invNo, { module: 1, height: small ? 24 : 34 }) }) : null));
}

/** #/scan/<code>: what a phone opens from a label; also the target of the scanner button. */
export async function scan(route) {
  const code = decodeURIComponent(route.params[0] ?? "");
  const { items } = await books("GET", `units?code=${encodeURIComponent(code)}`);
  if (items.length === 1) { location.replace(`#/units/${items[0].id}`); return h("div", { class: "page" }); }
  return h("div", { class: "page narrow" }, empty("scan", t("scan.unknown", { code }), t("scan.unknownText"),
    h("a", { class: "btn", href: `#/units?q=${encodeURIComponent(code)}` }, icon("search", "sm"), t("scan.search"))));
}
void toast; void L;
