// The first steps of new books, in the order a chain usually goes: company → structure → sites →
// equipment → people → labels → rules. Each step knows when it is done; sample data can be added or removed.
import { h, icon, field, select, toast, confirmDialog } from "../ui.js";
import { t } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, loadBoot } from "../state.js";
import { SITE_KINDS } from "/shared/model.js";

export async function startSteps() {
  const [units, sample] = await Promise.all([books("GET", "units?limit=1").catch(() => ({ total: 0 })), books("GET", "sample").catch(() => ({ present: false }))]);
  const b = S.boot;
  const seen = b.prefs?.start ?? {};
  return {
    sample: sample.present,
    steps: [
      { k: "company", done: !!b.settings.company?.legalName, href: "#/settings/org", perm: "settings" },
      { k: "structure", done: !!seen.structure || b.models.length > 0, href: "#/catalog", perm: "catalog", mark: true },
      { k: "sites", done: b.sites.length > 0, href: null, perm: "sites" },
      { k: "equipment", done: units.total > 0, href: "#/import", perm: "receive" },
      { k: "people", done: b.employees.length > 0 || b.members.length > 1, href: "#/people", perm: "people" },
      { k: "labels", done: !!seen.labels, href: "#/units", perm: null, mark: true },
      { k: "rules", done: !!seen.rules, href: "#/settings/protocol", perm: "settings", mark: true },
    ].filter((x) => !x.perm || can(x.perm)),
  };
}

const markSeen = async (k) => { S.boot.prefs = await books("PUT", "prefs", { start: { ...(S.boot.prefs?.start ?? {}), [k]: true } }).catch(() => S.boot.prefs); };

export async function start() {
  const { steps, sample } = await startSteps();
  const done = steps.filter((s) => s.done).length;
  const page = h("div", { class: "page narrow" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("start.title")), h("p", { class: "sub" }, t("start.sub", { done, total: steps.length })))),
    h("div", { class: "stack-bar", style: "height:8px" }, h("i", { class: "c-in_service", style: `flex:${done}` }), h("i", { style: `flex:${steps.length - done};background:transparent` })),
    ...steps.map((s, i) => stepCard(s, i)),
    can("settings") ? sampleCard(sample) : null,
    h("div", { class: "row", style: "justify-content:space-between" }, h("span", { class: "small muted" }, t("start.later")), h("a", { class: "btn", href: "#/" }, t("nav.home"))));
  return page;
}

function stepCard(s, i) {
  const head = h("div", { class: "row nowrap" }, h("span", { class: `ic ${s.done ? "good" : "accent"}`, style: "flex:none" }, s.done ? icon("check") : String(i + 1)),
    h("div", { class: "grow" }, h("b", {}, t(`start.${s.k}`)), h("div", { class: "small muted" }, t(`start.${s.k}.d`))));
  const body = [];
  if (s.k === "sites") body.push(quickSites());
  if (s.k === "company" && !s.done) body.push(quickCompany());
  if (s.k === "equipment") body.push(h("div", { class: "row" }, h("a", { class: "btn", href: "#/import" }, icon("upload", "sm"), t("start.import")), h("a", { class: "btn", href: "#/ops/new/receive" }, icon("inbox", "sm"), t("op.receive"))));
  if (s.k === "people") body.push(h("div", { class: "row" }, h("a", { class: "btn", href: "#/people" }, icon("users", "sm"), t("nav.people")), can("users") ? h("a", { class: "btn", href: "#/settings/users" }, icon("plus", "sm"), t("acc.add")) : null));
  if (s.href && !["equipment", "people"].includes(s.k)) body.push(h("div", { class: "row" }, h("a", { class: "btn", href: s.href, onclick: () => { if (s.mark) void markSeen(s.k); } }, t(`start.${s.k}.go`), icon("chevronR", "sm"))));
  return h("div", { class: `card stack${s.done ? " done-step" : ""}` }, head, body.length && !(s.done && s.k === "company") ? h("div", { class: "stack tight", style: "padding-left:46px" }, body) : null);
}

function quickCompany() {
  const name = h("input", { placeholder: t("ph.legalName") });
  const tax = h("input", { placeholder: "400000000", inputmode: "numeric" });
  return h("div", { class: "row" }, h("div", { style: "flex:2;min-width:200px" }, name), h("div", { style: "flex:1;min-width:140px" }, tax),
    h("button", { class: "btn primary", onclick: async () => {
      if (!name.value.trim()) return name.focus();
      if (await act(() => books("PUT", "settings", { company: { ...S.boot.settings.company, legalName: name.value, taxId: tax.value } }), t("ui.saved"))) { await loadBoot(); go("#/start"); }
    } }, t("ui.save")));
}

/** Several sites at once: name, code, kind. */
function quickSites() {
  const rows = [];
  const box = h("div", { class: "stack tight" });
  const add = () => {
    rows.push({ name: h("input", { placeholder: t("ph.siteName.store") }), code: h("input", { placeholder: "TB01", style: "width:90px" }), kind: select("kind", SITE_KINDS.map((k) => [k, t(`site.kind.${k}`)]), "store") });
    draw();
  };
  const draw = () => box.replaceChildren(...rows.map((r) => h("div", { class: "row nowrap" }, h("div", { style: "flex:1" }, r.name), r.code, r.kind)),
    h("div", { class: "row" }, h("button", { type: "button", class: "btn sm", onclick: add }, icon("plus", "sm"), t("start.addSite")),
      h("button", { type: "button", class: "btn sm primary", onclick: async () => {
        const todo = rows.filter((r) => r.name.value.trim());
        if (!todo.length) return;
        for (const r of todo) if (!(await act(() => books("POST", "sites", { name: { [document.documentElement.lang || "ka"]: r.name.value.trim() }, code: r.code.value, kind: r.kind.value })))) return;
        toast(t("start.sitesAdded", { n: todo.length }));
        await loadBoot(); go("#/start");
      } }, t("ui.save")),
      S.boot.sites.length ? h("a", { class: "btn sm ghost", href: "#/sites" }, t("start.sites.go")) : null));
  add(); add();
  return box;
}

function sampleCard(present) {
  return h("div", { class: "card stack", style: "border-style:dashed" },
    h("div", { class: "row nowrap" }, h("span", { class: "ic", style: "flex:none" }, icon("star")), h("div", { class: "grow" }, h("b", {}, t("start.sample")), h("div", { class: "small muted" }, t(present ? "start.sampleOn" : "start.sampleOff")))),
    h("div", { style: "padding-left:46px" }, present
      ? h("button", { class: "btn danger-ghost", onclick: async () => {
        if (!(await confirmDialog(t("start.sampleRemoveQ"), { danger: true, ok: t("start.sampleRemove") }))) return;
        if (await act(() => books("POST", "sample", { action: "remove" }), t("start.sampleRemoved"))) { await loadBoot(); go("#/start"); }
      } }, icon("trash", "sm"), t("start.sampleRemove"))
      : h("button", { class: "btn", onclick: async () => { if (await act(() => books("POST", "sample", {}), t("start.sampleAdded"))) { await loadBoot(); go("#/"); } } }, icon("star", "sm"), t("start.sampleAdd"))));
}
