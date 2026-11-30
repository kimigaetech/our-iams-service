// IT records next to the equipment: software licenses (seats given to units or employees), SIM cards with PIN / PUK,
// domains and certificates the server checks daily, subscriptions. Secrets are shown only on request.
import { h, icon, field, select, empty, fmtDate, isoDate, moneyInput, moneyEl, formDialog, confirmDialog, toast } from "../ui.js";
import { t, L } from "../i18n.js";
import { books, mode } from "../api.js";
import { S, can, go, act, siteOptions, siteName, empName } from "../state.js";
import { ASSET_KINDS } from "/shared/model.js";

const KIND_ICON = { license: "key", sim: "phone", domain: "globe", cert: "shield", subscription: "card" };
const untilOf = (a) => a.checked?.until ?? a.until;
function expiry(a) {
  const u = untilOf(a);
  if (!u) return h("span", { class: "faint" }, "—");
  const days = Math.ceil((u - Date.now()) / 86400000);
  const tone = days < 0 ? "bad" : days <= 30 ? "warn" : "good";
  return h("span", { class: `badge ${tone}` }, days < 0 ? t("it.expired") : t("it.days", { n: days }), " · ", fmtDate(u));
}

export async function it(route) {
  if (!can("it")) return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.forbidden")));
  if (route.params[0]) return assetPage(route.params[0]);
  const q = route.query;
  const kind = ASSET_KINDS.includes(q.get("kind")) ? q.get("kind") : "";
  const { items } = await books("GET", "assets");
  const list = items.filter((a) => (!kind || a.kind === kind) && (q.get("archived") === "1" || !a.archived)).sort((a, b) => (untilOf(a) ?? Infinity) - (untilOf(b) ?? Infinity));
  const edit = can("it");
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("it.title")), h("p", { class: "sub" }, t("it.sub"))),
      edit ? h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => assetDialog(null, kind || "license") }, icon("plus"), t("it.add"))) : null),
    h("div", { class: "chips" }, h("a", { class: `chip${!kind ? " on" : ""}`, href: "#/it" }, t("it.all")), ASSET_KINDS.map((k) => h("a", { class: `chip${kind === k ? " on" : ""}`, href: `#/it?kind=${k}` }, icon(KIND_ICON[k], "sm"), t(`it.k.${k}`)))),
    list.length ? h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("it.name")), h("th", {}, t("it.kind")), h("th", {}, t("it.usage")), h("th", {}, t("it.until")), h("th", { class: "right" }, t("it.cost")))),
      h("tbody", {}, list.map((a) => h("tr", { class: "link", onclick: () => go(`#/it/${a.id}`) },
        h("td", {}, h("div", { class: "cell-main" }, h("span", { class: "ic" }, icon(KIND_ICON[a.kind])), h("span", {}, h("div", { class: "t1" }, a.name), h("div", { class: "t2" }, [a.vendor, a.host, a.number, a.operator].filter(Boolean).join(" · "))))),
        h("td", {}, t(`it.k.${a.kind}`)),
        h("td", { class: "small" }, a.kind === "license" && a.seats ? h("span", { style: (a.assigned?.length ?? 0) > a.seats ? "color:var(--bad);font-weight:600" : "" }, t("it.seatsUsed", { used: a.assigned?.length ?? 0, seats: a.seats }))
          : a.assigned?.length ? t("it.givenTo", { n: a.assigned.length }) : a.siteId ? siteName(a.siteId) : "—"),
        h("td", {}, expiry(a), a.autoCheck ? h("div", { class: "tiny faint" }, a.checked?.at ? t("it.checkedAt", { at: fmtDate(a.checked.at, true) }) : t("it.notChecked")) : null),
        h("td", { class: "right" }, moneyEl(a.cost), a.period && a.period !== "once" ? h("span", { class: "tiny faint" }, ` / ${t(`it.per.${a.period}`)}`) : null))))))) : empty("key", t("it.none"), t("it.noneText")));
}

async function assetPage(id) {
  const a = await books("GET", `assets/${id}`);
  const edit = can("it");
  const reveal = async (field) => {
    const r = await act(() => books("POST", `assets/${id}/reveal`, { field }));
    if (!r) return;
    const inp = h("input", { value: r.value, readonly: true, onclick: (e) => e.target.select() });
    await formDialog(t(`it.secret.${field}`), h("div", { class: "stack" }, inp, h("p", { class: "tiny faint" }, t("it.revealLogged")),
      h("button", { type: "button", class: "btn sm", onclick: () => { navigator.clipboard?.writeText(r.value); toast(t("ui.copied")); } }, icon("copy", "sm"), t("ui.copy"))), () => true, { ok: t("ui.done") });
  };
  const units = a.assigned?.filter((x) => x.unitId) ?? [];
  const unitInfo = units.length ? (await books("GET", `units?all=1&limit=5000&ids=${units.map((x) => x.unitId).join(",")}`)).items : [];
  const facts = [
    [t("it.kind"), t(`it.k.${a.kind}`)], a.vendor && [t("it.vendor"), a.vendor], a.plan && [t("it.plan"), a.plan], a.account && [t("it.account"), a.account],
    a.number && [t("it.number"), a.number], a.iccid && ["ICCID", a.iccid], a.operator && [t("it.operator"), a.operator], a.host && [t("it.host"), a.host],
    a.contractNo && [t("ctr.contractNo"), a.contractNo], a.siteId && [t("unit.site"), siteName(a.siteId)],
    [t("it.until"), expiry(a)], a.cost && [t("it.cost"), h("span", {}, moneyEl(a.cost), a.period && a.period !== "once" ? ` / ${t(`it.per.${a.period}`)}` : "")],
    a.kind === "license" && [t("it.seats"), t("it.seatsUsed", { used: a.assigned?.length ?? 0, seats: a.seats ?? "∞" })],
  ].filter(Boolean);
  return h("div", { class: "page" },
    h("div", { class: "crumbs" }, h("a", { href: "#/it" }, t("it.title")), h("span", { class: "sep" }, "›"), a.name),
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, a.name), h("p", { class: "sub" }, t(`it.k.${a.kind}`))),
      edit ? h("div", { class: "actions" }, h("button", { class: "btn", onclick: () => assetDialog(a, a.kind) }, icon("edit", "sm"), t("ui.edit"))) : null),
    a.checked?.error ? h("div", { class: "note warn" }, icon("alert", "sm"), t("it.checkError", { e: a.checked.error })) : null,
    a.checked && !a.checked.error && a.kind === "cert" && a.checked.ok === false ? h("div", { class: "note bad" }, t("it.certBad")) : null,
    h("div", { class: "cols-2-1" },
      h("div", { class: "stack" },
        h("div", { class: "card" }, h("div", { class: "facts" }, facts.map(([k, v]) => h("div", { class: "fact" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v)))),
          a.note ? h("p", { class: "note", style: "margin-top:12px" }, a.note) : null),
        a.assigned?.length ? h("div", { class: "card" }, h("h2", { style: "margin-bottom:8px" }, t("it.assigned")), h("div", { class: "list" },
          a.assigned.map((x) => x.unitId ? h("a", { class: "list-item", href: `#/units/${x.unitId}` }, icon("box", "sm"), unitInfo.find((u) => u.id === x.unitId)?.invNo ?? x.unitId)
            : h("a", { class: "list-item", href: `#/people/${x.employeeId}` }, icon("user", "sm"), empName(x.employeeId) || "—")))) : null),
      h("div", { class: "stack" },
        Object.entries(a.secrets ?? {}).some(([, v]) => v) ? h("div", { class: "card stack" }, h("h2", {}, t("it.secrets")),
          Object.entries(a.secrets).filter(([, v]) => v).map(([k]) => h("div", { class: "row" }, h("span", { class: "grow" }, t(`it.secret.${k}`)), h("code", {}, "••••••"),
            h("button", { class: "btn sm", onclick: () => reveal(k) }, icon("eye", "sm"), t("it.show"))))) : null,
        a.checked ? h("div", { class: "card" }, h("h2", { style: "margin-bottom:8px" }, t("it.lastCheck")), h("div", { class: "small" }, fmtDate(a.checked.at, true)),
          a.checked.issuer ? h("div", { class: "small muted" }, a.checked.issuer) : null, a.checked.names?.length ? h("div", { class: "tiny faint" }, a.checked.names.join(", ")) : null) : null)));
}

async function assetDialog(a, kind0) {
  let kind = a?.kind ?? kind0;
  const body = h("div", { class: "form-grid" });
  const fields = {};
  const draw = () => {
    const v = (k, attrs = {}) => (fields[k] ??= h("input", { value: a?.[k] ?? "", ...attrs }));
    const kindSel = a ? null : select("kind", ASSET_KINDS.map((k) => [k, t(`it.k.${k}`)]), kind, { onchange: (e) => { kind = e.target.value; draw(); } });
    fields.until ??= h("input", { type: "date", value: isoDate(a?.until) });
    fields.cost ??= moneyInput(a?.cost, S.boot.settings.currency);
    fields.period ??= select("period", ["once", "month", "year"].map((p) => [p, t(`it.per.${p}`)]), a?.period ?? "once");
    fields.site ??= select("site", [["", "—"], ...siteOptions()], a?.siteId ?? "");
    fields.note ??= Object.assign(h("textarea", { rows: 2 }), { value: a?.note ?? "" });
    fields.auto ??= h("input", { type: "checkbox", checked: a ? !!a.autoCheck : true });
    const secret = (k) => (fields[`s_${k}`] ??= h("input", { type: "password", autocomplete: "new-password", value: a?.secrets?.[k] ? "••••••" : "", placeholder: a?.secrets?.[k] ? t("adm.secretKeep") : "" }));
    const assigned = (fields.assigned ??= assignPicker(a?.assigned ?? []));
    body.replaceChildren(
      kindSel ? field(t("it.kind"), kindSel) : null,
      field(t("it.name"), v("name", { required: true, placeholder: t(`ph.it.${kind}`) }), { req: true }),
      ["license", "subscription"].includes(kind) ? field(t("it.vendor"), v("vendor", { placeholder: "Microsoft" })) : null,
      kind === "subscription" ? field(t("it.plan"), v("plan")) : null,
      kind === "subscription" ? field(t("it.account"), v("account")) : null,
      kind === "license" ? field(t("it.seats"), v("seats", { type: "number", min: 0 }), { hint: t("it.seatsHint") }) : null,
      kind === "license" ? field(t("it.secret.key"), secret("key")) : null,
      kind === "sim" ? field(t("it.number"), v("number", { placeholder: "+995 5xx xx xx xx" })) : null,
      kind === "sim" ? field(t("it.operator"), v("operator", { placeholder: "Magti, Silknet, Cellfie" })) : null,
      kind === "sim" ? field("ICCID", v("iccid")) : null,
      kind === "sim" ? field("PIN", secret("pin")) : null, kind === "sim" ? field("PUK", secret("puk")) : null,
      ["domain", "cert"].includes(kind) ? field(t("it.host"), v("host", { placeholder: kind === "cert" ? "shop.example.ge" : "example.ge" }), { req: true }) : null,
      ["domain", "cert"].includes(kind) ? h("label", { class: "check wide" }, fields.auto, h("span", {}, t("it.auto"), h("small", {}, mode.local ? t("it.autoDemo") : t(`it.auto.${kind}`)))) : null,
      field(t("it.until"), fields.until, { hint: ["domain", "cert"].includes(kind) ? t("it.untilAuto") : null }),
      field(t("it.cost"), fields.cost.el), field(t("it.period"), fields.period), field(t("unit.site"), fields.site),
      ["license", "sim", "subscription"].includes(kind) ? field(t("it.assigned"), assigned.el, { wide: true, hint: t("it.assignedHint") }) : null,
      field(t("op.note"), fields.note, { wide: true }),
      a ? h("div", { class: "wide row" },
        h("button", { type: "button", class: "btn sm ghost", onclick: async (e) => { if (await act(() => books("PATCH", `assets/${a.id}`, { archived: !a.archived }), t("ui.saved"))) { const d = e.target.closest("dialog"); d.close(); d.remove(); go("#/it"); } } }, a.archived ? t("it.unarchive") : t("it.archive")),
        h("button", { type: "button", class: "btn sm ghost danger-ghost", onclick: async (e) => { if (!(await confirmDialog(t("it.removeQ"), { danger: true, ok: t("ui.delete") }))) return; if (await act(() => books("DELETE", `assets/${a.id}`), t("ui.deleted"))) { const d = e.target.closest("dialog"); d.close(); d.remove(); go("#/it"); } } }, icon("trash", "sm"), t("ui.delete"))) : null);
  };
  draw();
  const r = await formDialog(a ? a.name : t("it.add"), body, () => {
    const val = (k) => fields[k]?.value ?? undefined;
    const secrets = {};
    for (const k of ["key", "pin", "puk"]) if (fields[`s_${k}`]) secrets[k] = fields[`s_${k}`].value;
    return books(a ? "PATCH" : "POST", a ? `assets/${a.id}` : "assets", {
      kind, name: val("name"), vendor: val("vendor"), plan: val("plan"), account: val("account"), seats: val("seats"), number: val("number"), operator: val("operator"), iccid: val("iccid"), host: val("host"),
      until: fields.until.value || null, cost: fields.cost.value(), period: fields.period.value, siteId: fields.site.value || null, note: fields.note.value, autoCheck: fields.auto.checked,
      ...(fields.assigned ? { assigned: fields.assigned.value() } : {}), secrets,
    });
  }, { wide: true });
  if (r) go(`#/it/${r.id}`);
}

/** Units (by inventory number) and employees a license or a SIM card is given to. */
function assignPicker(initial) {
  const list = [...initial];
  const box = h("div", { class: "chips" });
  const inv = h("input", { placeholder: t("it.addUnitPh"), style: "max-width:220px" });
  const emp = select("emp", [["", t("it.addEmployee")], ...S.boot.employees.filter((e) => e.active).map((e) => [e.id, e.name])], "");
  const draw = () => box.replaceChildren(...list.map((x, i) => h("span", { class: "chip on" }, x.unitId ? (x.inv ?? t("it.unit")) : empName(x.employeeId), h("button", { type: "button", class: "linkish", onclick: () => { list.splice(i, 1); draw(); } }, " ×"))));
  inv.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter" || !inv.value.trim()) return;
    e.preventDefault();
    const { items } = await books("GET", `units?code=${encodeURIComponent(inv.value.trim())}`);
    if (!items[0]) return toast(t("scan.unknown", { code: inv.value }), true);
    if (!list.some((x) => x.unitId === items[0].id)) list.push({ unitId: items[0].id, inv: items[0].invNo });
    inv.value = "";
    draw();
  });
  emp.addEventListener("change", () => { if (emp.value && !list.some((x) => x.employeeId === emp.value)) list.push({ employeeId: emp.value }); emp.value = ""; draw(); });
  draw();
  return { el: h("div", { class: "stack tight" }, box, h("div", { class: "row" }, inv, emp)), value: () => list.map(({ unitId, employeeId }) => ({ unitId: unitId ?? null, employeeId: employeeId ?? null })) };
}
void L;
