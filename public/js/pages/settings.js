// Settings: the company, accounting rules, reason lists, protocol of acts, accounts and templates of
// permissions, security, the change log, integrations, the map, data.
import { h, icon, field, select, l10nInput, formDialog, confirmDialog, toast, avatar, errText, isoDate, ago } from "../ui.js";
import { t, L } from "../i18n.js";
import { api, books, mode } from "../api.js";
import { S, can, go, act, loadBoot } from "../state.js";
import { PROTOCOL } from "/shared/model.js";
import { mapView } from "./map.js";
import { codeCard } from "./account.js";
import { accountsTab, templatesTab, permsEditor } from "./users.js";
import { historyTab } from "./history.js";

const TABS = [["company", "settings"], ["users", "users"], ["templates", "users"], ["rules", "settings"], ["reasons", "settings"], ["protocol", "settings"], ["security", "settings"], ["history", "history"], ["integrations", "settings"], ["map", "settings"], ["data", "export"]];

export async function settings(route) {
  const tabs = TABS.filter(([, p]) => can(p));
  const tab = tabs.find(([k]) => k === route.params[0])?.[0] ?? tabs[0]?.[0];
  if (!tab) return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.forbidden")));
  const body = await PAGES[tab](route);
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.settings")), h("p", { class: "sub" }, t("set.sub")))),
    h("div", { class: "seg", style: "flex-wrap:wrap" }, tabs.map(([k]) => h("a", { class: k === tab ? "on" : "", href: `#/settings/${k}` }, t(`set.tab.${k}`)))),
    body);
}

const saveSettings = async (patch, msg = t("ui.saved")) => {
  const r = await act(() => books("PUT", "settings", patch), msg);
  if (r) await loadBoot();
  return r;
};
const saveBar = (fn) => h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary", onclick: fn }, t("ui.save")));

const PAGES = {
  async company() {
    const c = S.boot.settings.company;
    const name = h("input", { value: c.name ?? "", placeholder: t("ph.company") });
    const legal = h("input", { value: c.legalName, placeholder: t("ph.legalName") });
    const tax = h("input", { value: c.taxId, placeholder: "400000000", inputmode: "numeric" });
    const addr = h("input", { value: c.address, placeholder: t("ph.address") });
    const phone = h("input", { value: c.phone, placeholder: "+995 32 2 00 00 00" });
    const cur = select("currency", [["GEL", "₾ GEL"], ["USD", "USD"], ["EUR", "EUR"]], S.boot.settings.currency);
    return h("div", { class: "card stack" },
      h("div", { class: "form-grid" },
        field(t("first.company"), name, { hint: t("set.nameHint") }),
        field(t("set.legalName"), legal, { hint: t("set.legalNameHint") }), field(t("set.taxId"), tax, { hint: t("set.taxIdHint") }),
        field(t("site.address"), addr), field(t("site.phone"), phone),
        field(t("set.currency"), cur, { hint: t("set.currencyHint") })),
      saveBar(() => saveSettings({ company: { name: name.value, legalName: legal.value, taxId: tax.value, address: addr.value, phone: phone.value }, currency: cur.value })));
  },
  async rules() {
    const s = S.boot.settings;
    const pattern = h("input", { value: s.invPattern, required: true });
    const preview = h("span", { class: "inv" });
    const drawPreview = () => { preview.textContent = pattern.value.replace(/\{seq(?::(\d))?\}/g, (_, d) => "0".repeat(Math.max(0, Number(d || 1) - 2)) + "42").replace(/\{site\}/g, "TB01").replace(/\{class\}/g, "REF").replace(/\{yyyy\}/g, new Date().getFullYear()).replace(/\{yy\}/g, String(new Date().getFullYear()).slice(2)); };
    pattern.addEventListener("input", drawPreview);
    drawPreview();
    const chk = (k, label, hint) => { const el = h("input", { type: "checkbox", checked: !!s[k], "data-k": k }); return h("label", { class: "check" }, el, h("span", {}, label, h("small", {}, hint))); };
    const recv = select("receiveState", [["in_stock", t("state.in_stock")], ["in_service", t("state.in_service")]], s.receiveState);
    const acc = select("acceptState", [["in_service", t("state.in_service")], ["in_stock", t("state.in_stock")]], s.acceptState);
    const svc = h("input", { type: "number", min: 0, value: s.serviceDays });
    const warn = h("input", { type: "number", min: 0, value: s.warrantyWarnDays });
    const box = h("div", { class: "stack" },
      chk("transferNeedsAccept", t("set.transferNeedsAccept"), t("set.transferNeedsAcceptHint")),
      chk("disposeNeedsApproval", t("set.disposeNeedsApproval"), t("set.disposeNeedsApprovalHint")),
      chk("disposeFourEyes", t("set.disposeFourEyes"), t("set.disposeFourEyesHint")));
    const dep = s.depreciation ?? {};
    const life = h("input", { type: "number", min: 0.5, step: "0.5", value: dep.lifeYears ?? 5 });
    const salvage = h("input", { type: "number", min: 0, max: 90, value: dep.salvagePct ?? 0 });
    const start = select("start", [["next_month", t("set.depNext")], ["same_month", t("set.depSame")]], dep.start ?? "next_month");
    const sla = Object.fromEntries(["urgent", "high", "normal", "low"].map((p) => [p, h("input", { type: "number", min: 1, value: s.sla?.[p] ?? "" })]));
    return h("div", { class: "stack" },
      h("div", { class: "card stack" }, h("h2", {}, t("set.inv")),
        h("div", { class: "form-grid" }, field(t("set.invPattern"), pattern, { req: true, hint: t("set.invPatternHint") }), h("div", { class: "field" }, h("span", {}, t("set.preview")), h("div", { style: "padding-top:8px" }, preview)))),
      h("div", { class: "card stack" }, h("h2", {}, t("set.flow")), box,
        h("div", { class: "form-grid" }, field(t("set.receiveState"), recv), field(t("set.acceptState"), acc), field(t("set.serviceDays"), svc, { hint: t("set.serviceDaysHint") }), field(t("set.warrantyWarnDays"), warn)),
        h("p", { class: "small muted" }, t("set.protocolMoved"), " ", h("a", { href: "#/settings/protocol" }, t("set.tab.protocol")))),
      h("div", { class: "card stack" }, h("h2", {}, t("set.dep")), h("p", { class: "small muted" }, t("set.depHint")),
        h("div", { class: "form-grid" }, field(t("set.depLife"), life, { hint: t("set.depLifeHint") }), field(t("set.depSalvage"), salvage), field(t("set.depStart"), start))),
      h("div", { class: "card stack" }, h("h2", {}, t("set.sla")), h("p", { class: "small muted" }, t("set.slaHint")),
        h("div", { class: "form-grid" }, Object.entries(sla).map(([p, el]) => field(t(`rq.p.${p}`), el, { hint: t("set.hours") })))),
      saveBar(() => {
        const b = { invPattern: pattern.value, receiveState: recv.value, acceptState: acc.value, serviceDays: svc.value, warrantyWarnDays: warn.value, depreciation: { lifeYears: life.value, salvagePct: salvage.value, start: start.value }, sla: Object.fromEntries(Object.entries(sla).map(([p, el]) => [p, el.value])) };
        box.querySelectorAll("input[data-k]").forEach((i) => { b[i.dataset.k] = i.checked; });
        return saveSettings(b);
      }));
  },
  async reasons() {
    const all = structuredClone(S.boot.settings.reasons);
    const kinds = ["receive", "transfer", "repair", "service", "dispose"];
    const box = h("div", { class: "stack" });
    const draw = () => box.replaceChildren(...kinds.map((k) => h("div", { class: "card stack tight" },
      h("div", { class: "row", style: "justify-content:space-between" }, h("h2", {}, t(`op.${k}`)), h("button", { class: "btn sm", onclick: () => { all[k] = [...(all[k] ?? []), { id: `r${Date.now().toString(36)}` }]; draw(); } }, icon("plus", "sm"), t("set.addReason"))),
      ...(all[k] ?? []).map((r, i) => {
        const inp = l10nInput(r, { placeholder: t(`ph.reason.${k}`) });
        inp.input.addEventListener("input", () => Object.assign(r, { ka: undefined, en: undefined, ru: undefined }, inp.value()));
        inp.el.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => Object.assign(r, inp.value())));
        return h("div", { class: "row nowrap" }, h("div", { class: "grow" }, inp.el), h("button", { class: "icon-btn", title: t("ui.remove"), onclick: () => { all[k].splice(i, 1); draw(); } }, icon("x", "sm")));
      }))));
    draw();
    return h("div", { class: "stack" }, h("p", { class: "muted small" }, t("set.reasonsHint")), box, saveBar(() => saveSettings({ reasons: all })));
  },
  users: () => accountsTab(),
  templates: () => templatesTab(),
  async integrations() {
    if (mode.local) return h("div", { class: "note info" }, t("int.demo"));
    const [tk, hk, dl] = await Promise.all([api("GET", "integrations/tokens"), api("GET", "integrations/hooks"), api("GET", "integrations/deliveries")]);
    const once = (title, text, value) => formDialog(title, h("div", { class: "stack" }, h("p", {}, text), h("input", { value, readonly: true, onclick: (e) => e.target.select() }),
      h("button", { type: "button", class: "btn sm", onclick: () => { navigator.clipboard?.writeText(value); toast(t("ui.copied")); } }, icon("copy", "sm"), t("ui.copy"))), () => true, { ok: t("ui.done") });
    const newToken = async () => {
      const name = h("input", { required: true, placeholder: t("int.tokenNamePh") });
      const perms = permsEditor([]);
      const days = h("input", { type: "number", min: 0, value: 365 });
      const r = await formDialog(t("int.newToken"), h("div", { class: "form-grid" }, field(t("ui.name"), name, { req: true }), field(t("int.tokenDays"), days, { hint: t("int.tokenDaysHint") }), field(t("int.tokenPerms"), perms.el, { wide: true, hint: t("int.tokenPermsHint") })),
        () => api("POST", "integrations/tokens", { name: name.value, perms: perms.value(), days: days.value }), { wide: true });
      if (r) { await once(t("int.tokenMade"), t("int.tokenOnce"), r.token); go("#/settings/integrations"); }
    };
    const hookForm = async (hk0) => {
      const url = h("input", { type: "url", required: true, value: hk0?.url ?? "", placeholder: "https://erp.example.ge/iams/hook" });
      const evs = h("div", { class: "chips" }, hk.events.map((e) => h("label", { class: `chip${!hk0 || hk0.events.includes(e) ? " on" : ""}` }, h("input", { type: "checkbox", value: e, checked: !hk0 || hk0.events.includes(e), style: "display:none", onchange: (x) => x.target.parentElement.classList.toggle("on", x.target.checked) }), t(`int.ev.${e.replace(".", "_")}`))));
      const r = await formDialog(hk0 ? t("int.editHook") : t("int.newHook"), h("div", { class: "stack" }, field("URL", url, { req: true, hint: t("int.urlHint") }), field(t("int.events"), evs)),
        () => api(hk0 ? "PATCH" : "POST", hk0 ? `integrations/hooks/${hk0.id}` : "integrations/hooks", { url: url.value, events: [...evs.querySelectorAll("input:checked")].map((i) => i.value) }), { wide: true });
      if (r?.secret) await once(t("int.hookMade"), t("int.secretOnce"), r.secret);
      if (r) go("#/settings/integrations");
    };
    const live = (x) => !x.revoked_at && !(x.expires_at && x.expires_at < Date.now());
    return h("div", { class: "stack" },
      h("div", { class: "card stack" }, h("div", { class: "card-head", style: "margin:0" }, h("div", {}, h("h2", {}, t("int.tokens")), h("div", { class: "sub" }, t("int.tokensHint"), " ", h("a", { href: "#/help/api" }, t("int.docs")))), h("button", { class: "btn sm primary", onclick: newToken }, icon("plus", "sm"), t("int.newToken"))),
        tk.items.length ? h("table", { class: "t small" }, h("tbody", {}, tk.items.map((x) => h("tr", { class: live(x) ? "" : "muted" },
          h("td", {}, h("b", {}, x.name)), h("td", { class: "small" }, x.perms.length ? x.perms.map((p) => t(`perm.${p}`)).join(", ") : t("int.readOnly")), h("td", {}, x.last_used ? t("int.used", { ago: ago(x.last_used) }) : t("int.neverUsed")),
          h("td", {}, x.revoked_at ? t("int.revoked") : x.expires_at ? t("int.until", { d: isoDate(x.expires_at) }) : "∞"),
          h("td", { class: "right" }, live(x) ? h("button", { class: "btn sm ghost danger-ghost", onclick: async () => { if (await confirmDialog(t("int.revokeQ"), { danger: true })) { await act(() => api("DELETE", `integrations/tokens/${x.id}`), t("int.revoked")); go("#/settings/integrations"); } } }, t("int.revoke")) : null))))) : h("p", { class: "small muted" }, t("int.noTokens"))),
      h("div", { class: "card stack" }, h("div", { class: "card-head", style: "margin:0" }, h("div", {}, h("h2", {}, t("int.hooks")), h("div", { class: "sub" }, t("int.hooksHint"))), h("button", { class: "btn sm primary", onclick: () => hookForm(null) }, icon("plus", "sm"), t("int.newHook"))),
        hk.items.length ? h("div", { class: "list" }, hk.items.map((x) => h("div", { class: "list-item" },
          h("span", { class: "grow" }, h("div", { class: "t1 mono" }, x.url), h("div", { class: "t2" }, x.events.map((e) => t(`int.ev.${e.replace(".", "_")}`)).join(", "))),
          h("label", { class: "check inline" }, h("input", { type: "checkbox", checked: x.active, onchange: (e) => act(() => api("PATCH", `integrations/hooks/${x.id}`, { active: e.target.checked }), t("ui.saved")) }), t("int.active")),
          h("button", { class: "btn sm", onclick: () => act(() => api("POST", `integrations/hooks/${x.id}/test`), t("int.testSent")) }, t("int.test")),
          h("button", { class: "icon-btn", onclick: () => hookForm(x) }, icon("edit", "sm")),
          h("button", { class: "icon-btn", onclick: async () => { if (await confirmDialog(t("int.removeHookQ"), { danger: true })) { await act(() => api("DELETE", `integrations/hooks/${x.id}`)); go("#/settings/integrations"); } } }, icon("trash", "sm"))))) : h("p", { class: "small muted" }, t("int.noHooks")),
        dl.items.length ? h("details", {}, h("summary", { class: "small" }, t("int.deliveries")), h("table", { class: "t small" }, h("tbody", {}, dl.items.map((x) => h("tr", {}, h("td", { class: "nowrap" }, ago(x.created_at)), h("td", {}, x.event),
          h("td", {}, h("span", { class: `badge ${x.status === "sent" ? "good" : x.status === "failed" ? "bad" : "info"}` }, t(`adm.ms.${x.status}`))), h("td", { class: "tiny faint" }, `${x.last_code ?? ""} ${x.last_text ?? ""}`.slice(0, 80))))))) : null));
  },
  async protocol() {
    const cur = structuredClone(S.boot.settings.protocol ?? {});
    const steps = Object.keys(PROTOCOL);
    const table = h("table", { class: "t matrix" },
      h("thead", {}, h("tr", {}, h("th", {}, t("set.step")), h("th", {}, t("set.required")))),
      h("tbody", {}, steps.map((st) => h("tr", {}, h("td", {}, h("div", {}, t(`ps.${st}`)), h("div", { class: "tiny faint" }, t(`ps.${st}.d`))),
        h("td", {}, h("div", { class: "chips" }, PROTOCOL[st].map((f) => h("label", { class: `chip${cur[st]?.includes(f) ? " on" : ""}` },
          h("input", { type: "checkbox", style: "display:none", checked: !!cur[st]?.includes(f), onchange: (e) => {
            cur[st] = e.target.checked ? [...new Set([...(cur[st] ?? []), f])] : (cur[st] ?? []).filter((x) => x !== f);
            e.target.parentElement.classList.toggle("on", e.target.checked);
          } }), f === "photo" ? icon("camera", "sm") : null, t(`pf.${f}`)))))))));
    return h("div", { class: "stack" }, h("p", { class: "muted small" }, t("set.protocolHint")),
      h("div", { class: "card flush" }, h("div", { class: "table-wrap" }, table)),
      saveBar(() => saveSettings({ protocol: cur })));
  },
  history: (route) => historyTab(route),
  async security() {
    const sec = S.boot.settings.security ?? {};
    const req = h("input", { type: "checkbox", checked: !!sec.require2fa });
    const years = h("input", { type: "number", min: 1, max: 10, value: sec.historyYears ?? 3 });
    const err = h("div", { class: "note bad hidden" });
    const save = async () => {
      err.classList.add("hidden");
      try {
        await books("PUT", "settings", { security: { require2fa: req.checked, historyYears: years.value } });
        toast(t("ui.saved")); await loadBoot(); S.me = await api("GET", "auth/me");
      } catch (e) {
        if (e.code === "err.need2faFirst") {
          const r = await act(() => api("POST", "auth/stepup"));
          if (r) await formDialog(t("sec.confirmTitle"), codeCard(r, { onDone: () => { document.querySelector("dialog")?.close(); save(); } }), () => true, { ok: t("ui.cancel") });
          return;
        }
        err.textContent = errText(e); err.classList.remove("hidden");
      }
    };
    return h("div", { class: "stack" },
      h("div", { class: "card stack" }, h("h2", {}, t("sec.signin")),
        h("label", { class: "check" }, req, h("span", {}, t("sec.require2fa"), h("small", {}, t("sec.require2faHint")))),
        h("div", { class: "form-grid" }, field(t("sec.historyYears"), years, { hint: t("sec.historyYearsHint") }))),
      err, saveBar(save));
  },
  async map() {
    const m = S.boot.settings.map;
    const prov = select("provider", [["osm", "OpenStreetMap"], ["google", "Google Maps"]], m.provider);
    const key = h("input", { value: m.googleKey, placeholder: "AIza…", autocomplete: "off", spellcheck: "false" });
    let center = m.center, zoom = m.zoom;
    const label = h("span", { class: "small muted" }, `${center[0].toFixed(4)}, ${center[1].toFixed(4)} · z${zoom}`);
    const preview = await mapView({ sites: S.boot.sites, center, zoom, provider: "osm", pick: (p) => { center = p; label.textContent = `${p[0].toFixed(4)}, ${p[1].toFixed(4)} · z${zoom}`; }, picked: center });
    preview.style.height = "320px";
    const z = h("input", { type: "number", min: 2, max: 18, value: zoom, oninput: (e) => { zoom = Number(e.target.value); label.textContent = `${center[0].toFixed(4)}, ${center[1].toFixed(4)} · z${zoom}`; } });
    return h("div", { class: "card stack" },
      h("div", { class: "form-grid" }, field(t("set.mapProvider"), prov, { hint: t("set.mapProviderHint") }), field(t("set.googleKey"), key, { hint: t("set.googleKeyHint") }), field(t("set.mapZoom"), z)),
      h("div", { class: "stack tight" }, h("b", { class: "small" }, t("set.mapCenter")), preview, label),
      saveBar(() => saveSettings({ map: { provider: prov.value, googleKey: key.value.trim(), center, zoom } })));
  },
  async data() {
    const file = h("input", { type: "file", accept: "application/json,.json" });
    return h("div", { class: "stack" },
      h("div", { class: "card stack" }, h("h2", {}, t("set.export")), h("p", { class: "muted small" }, t("set.exportHint")),
        h("div", {}, h("button", { class: "btn", onclick: async () => {
          const data = await act(() => books("GET", "export"));
          if (!data) return;
          const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" })), download: `iams-${(S.me.name || "books").replace(/\W+/g, "-").toLowerCase()}-${isoDate(Date.now())}.json` });
          a.click();
        } }, icon("download", "sm"), t("set.exportBtn")))),
      S.me.user.kind === "admin" ? h("div", { class: "card stack" }, h("h2", {}, t("set.import")), h("div", { class: "note warn" }, icon("alert", "sm"), t("set.importHint")), file,
        h("div", {}, h("button", { class: "btn danger", onclick: async () => {
          if (!file.files[0]) return toast(t("set.chooseFile"), true);
          let data;
          try { data = JSON.parse(await file.files[0].text()); } catch { return toast(t("err.importFormat"), true); }
          if (!(await confirmDialog(t("set.importQ"), { danger: true, ok: t("set.importBtn") }))) return;
          if (await act(() => books("POST", "import", data), t("set.imported"))) { await loadBoot(); go("#/"); }
        } }, icon("upload", "sm"), t("set.importBtn")))) : null,
      mode.local ? h("p", { class: "tiny faint" }, t("set.demoData")) : null);
  },
};

export { profile } from "./account.js";
