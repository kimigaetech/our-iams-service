// Employees: the people equipment is entrusted to (they need no account). Accounts are in settings → members.
import { h, icon, field, select, formDialog, confirmDialog, toast, empty, fact, badge, avatar, fmtNum } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, loadBoot, mdlName, siteName, siteOptions } from "../state.js";

export async function people(route) {
  const showAll = route.query.get("all") === "1";
  const { items } = await books("GET", "units?limit=5000");
  const held = {};
  for (const u of items) if (u.holderId) held[u.holderId] = (held[u.holderId] ?? 0) + 1;
  const list = S.boot.employees.filter((e) => showAll || e.active).sort((a, b) => a.name.localeCompare(b.name));
  const edit = can("people");
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.people")), h("p", { class: "sub" }, t("emp.sub"))),
      h("div", { class: "actions" }, h("a", { class: "btn", href: showAll ? "#/people" : "#/people?all=1" }, showAll ? t("emp.activeOnly") : t("emp.showAll")),
        edit ? h("button", { class: "btn primary", onclick: () => empDialog(null) }, icon("plus"), t("emp.new")) : null)),
    list.length ? h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, t("emp.name")), h("th", {}, t("emp.position")), h("th", {}, t("emp.site")), h("th", {}, t("emp.contacts")), h("th", { class: "right" }, t("emp.holds")))),
      h("tbody", {}, list.map((e) => h("tr", { class: "link", onclick: () => go(`#/people/${e.id}`) },
        h("td", {}, h("div", { class: "cell-main" }, avatar(e.name, "sm"), h("span", { class: "t1" }, e.name, e.active ? null : h("span", { class: "tag", style: "margin-left:6px" }, t("emp.inactive"))))),
        h("td", { class: "small" }, e.position || "—"), h("td", { class: "small" }, e.siteId ? siteName(e.siteId) : "—"),
        h("td", { class: "small muted" }, [e.phone, e.email].filter(Boolean).join(" · ") || "—"),
        h("td", { class: "right num" }, fmtNum(held[e.id] ?? 0))))))))
      : h("div", { class: "card" }, empty("users", t("emp.empty"), t("emp.emptyText"), edit ? h("button", { class: "btn primary", onclick: () => empDialog(null) }, icon("plus"), t("emp.new")) : null)));
}

export async function empDialog(e) {
  const name = h("input", { value: e?.name ?? "", required: true, placeholder: t("ph.personName") });
  const position = h("input", { value: e?.position ?? "", placeholder: t("ph.position"), list: "positions" });
  const site = select("site", [["", "—"], ...siteOptions()], e?.siteId ?? "");
  const phone = h("input", { value: e?.phone ?? "", placeholder: "+995 5XX XX XX XX", type: "tel" });
  const email = h("input", { value: e?.email ?? "", type: "email", placeholder: "name@company.ge" });
  const pno = h("input", { value: e?.personalNo ?? "", placeholder: t("ph.personalNo"), inputmode: "numeric" });
  const active = h("input", { type: "checkbox", checked: e ? e.active : true });
  const r = await formDialog(e ? t("emp.edit") : t("emp.new"), h("div", { class: "form-grid" },
    field(t("emp.name"), name, { req: true }), field(t("emp.position"), position), field(t("emp.site"), site),
    field(t("emp.phone"), phone), field(t("emp.email"), email), field(t("emp.personalNo"), pno, { hint: t("emp.personalNoHint") }),
    h("label", { class: "check wide" }, active, h("span", {}, t("emp.active"), h("small", {}, t("emp.activeHint")))),
    h("datalist", { id: "positions" }, ["pos.director", "pos.storeManager", "pos.deputy", "pos.cashier", "pos.merch", "pos.storekeeper", "pos.it", "pos.engineer", "pos.security"].map((k) => h("option", { value: t(k) })))),
  () => books(e ? "PATCH" : "POST", e ? `employees/${e.id}` : "employees", { name: name.value, position: position.value, siteId: site.value || null, phone: phone.value, email: email.value, personalNo: pno.value, active: active.checked }), { wide: true });
  if (r) { toast(t("ui.saved")); await loadBoot(); go(`#/people/${r.id}`); }
}

export async function person(route) {
  const [id] = route.params;
  const e = S.maps.emp.get(id);
  if (!e) throw Object.assign(new Error(), { code: "err.notFound" });
  const { items } = await books("GET", `units?holder=${id}&limit=2000`);
  const edit = can("people");
  const member = S.boot.members.find((m) => m.employeeId === id);
  return h("div", { class: "page" },
    h("div", { class: "crumbs" }, h("a", { href: "#/people" }, t("nav.people"))),
    h("div", { class: "page-head" },
      h("div", { class: "row nowrap" }, avatar(e.name), h("div", {}, h("h1", {}, e.name), h("p", { class: "sub" }, [e.position, e.siteId ? siteName(e.siteId) : null, e.active ? null : t("emp.inactive")].filter(Boolean).join(" · ")))),
      h("div", { class: "actions" },
        can("assign") ? h("a", { class: "btn", href: `#/ops/new/assign${items.length ? `?units=${items.map((u) => u.id).join(",")}` : ""}` }, icon("user", "sm"), t("emp.reassign")) : null,
        edit ? h("button", { class: "btn", onclick: () => empDialog(e) }, icon("edit", "sm"), t("ui.edit")) : null,
        edit && !items.length ? h("button", { class: "btn ghost danger-ghost", onclick: async () => {
          if (!(await confirmDialog(t("emp.deleteQ"), { danger: true, ok: t("ui.delete") }))) return;
          if (await act(() => books("DELETE", `employees/${id}`), t("ui.deleted"))) { await loadBoot(); go("#/people"); }
        } }, icon("trash", "sm")) : null)),
    h("div", { class: "cols-2-1" },
      h("div", { class: "card flush" }, h("div", { class: "card-head" }, h("div", {}, h("h2", {}, t("emp.holdsTitle")), h("div", { class: "sub" }, tn("n.units", items.length)))),
        items.length ? h("div", { class: "table-wrap" }, h("table", { class: "t" }, h("tbody", {}, items.map((u) => h("tr", { class: "link", onclick: () => go(`#/units/${u.id}`) },
          h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", {}, mdlName(u.modelId)), h("td", { class: "small muted" }, siteName(u.siteId)), h("td", {}, badge(u.state)))))))
          : h("p", { class: "muted small", style: "padding:0 var(--pad) var(--pad)" }, t("emp.holdsNone"))),
      h("div", { class: "card" }, h("div", { class: "facts", style: "grid-template-columns:1fr" },
        fact(t("emp.phone"), e.phone || "—"), fact(t("emp.email"), e.email || "—"), fact(t("emp.personalNo"), e.personalNo || "—"),
        fact(t("emp.account"), member ? `${member.name} · ${t(`kind.${member.kind}`)}` : t("emp.noAccount"))))));
}
void L;
