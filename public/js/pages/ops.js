// Journal of operations, one operation with its next step (accept, approve, count), and its printable act.
import { h, icon, fmtDate, opBadge, badge, empty, select, moneyEl, field, formDialog, confirmDialog, toast, isoDate } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books, photo } from "../api.js";
import { S, can, go, act, siteName, mdlName, reasonName, empName, roomName, inScope } from "../state.js";
import { OP_MENU, OP_STATUS } from "/shared/model.js";
import { opLine } from "./home.js";
import { refreshCounts } from "../app.js";
import { BRAND } from "/shared/brand.js";
import { photosInput, gallery, scanDialog } from "../media.js";
import { P } from "./opnew.js";
import { enqueue, isOffline, queued } from "../offline.js";

export async function ops(route) {
  const q = route.query;
  const params = new URLSearchParams(q);
  params.set("limit", "300");
  const { items, total } = await books("GET", `ops?${params}`);
  const setQ = (patch) => { const n = new URLSearchParams(q); for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k); go(`#/ops${n.toString() ? `?${n}` : ""}`); };
  const waiting = [q.get("status") === "in_transit,pending,open", "in_transit,pending,open"];
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.ops")), h("p", { class: "sub" }, tn("n.ops", total))),
      h("div", { class: "actions" }, h("a", { class: "btn primary", href: "#/ops/new" }, icon("plus"), t("op.new")))),
    h("div", { class: "card stack tight" },
      h("div", { class: "row" },
        h("div", { style: "flex:1;min-width:180px" }, select("kind", [["", t("ops.allKinds")], ...OP_MENU.map((k) => [k, t(`op.${k}`)])], q.get("kind"), { onchange: (e) => setQ({ kind: e.target.value }) })),
        h("div", { style: "flex:1;min-width:180px" }, select("status", [["", t("ops.allStatuses")], ...OP_STATUS.map((s) => [s, t(`opst.${s}`)])], q.get("status"), { onchange: (e) => setQ({ status: e.target.value }) })),
        h("div", { style: "flex:1;min-width:180px" }, select("site", [["", t("units.allSites")], ...S.boot.sites.map((s) => [s.id, L(s.name)])], q.get("site"), { onchange: (e) => setQ({ site: e.target.value }) }))),
      h("div", { class: "chips" },
        h("button", { class: `chip${waiting[0] ? " on" : ""}`, onclick: () => setQ({ status: waiting[0] ? "" : waiting[1] }) }, icon("clock", "sm"), t("ops.waiting")),
        h("button", { class: `chip${q.get("mine") === "1" ? " on" : ""}`, onclick: () => setQ({ mine: q.get("mine") === "1" ? "" : "1" }) }, icon("user", "sm"), t("ops.mine")))),
    h("div", { class: "card" }, items.length ? h("div", { class: "timeline" }, items.map(opLine)) : empty("list", t("ops.empty"), t("ops.emptyText"))));
}

const PERSON = (p, at) => p ? `${p.name} · ${fmtDate(at, true)}` : "—";

export async function op(route) {
  const [id] = route.params;
  const o = await books("GET", `ops/${id}`);
  const units = o.units ?? [];
  const page = h("div", { class: "page" });
  const reload = () => { refreshCounts(); go(`#/ops/${id}`); };

  const flow = o.kind === "transfer" ? h("div", { class: "flow" }, siteName(o.siteId), icon("arrowR"), siteName(o.toSiteId))
    : o.siteId ? h("div", { class: "flow" }, icon("store", "sm"), siteName(o.siteId)) : null;

  const facts = [
    [t("op.by"), PERSON(o.by, o.at)],
    o.reason ? [t("op.reason"), reasonName(o.kind === "repair_done" ? "repair" : o.kind, o.reason)] : null,
    o.supplier ? [t("unit.supplier"), o.supplier] : null,
    o.docNo ? [t("op.docNo"), o.docNo] : null,
    o.carrier || o.vehicle ? [t("opf.carrier"), [o.carrier, o.vehicle].filter(Boolean).join(" · ")] : null,
    o.expectedAt ? [o.kind === "repair" ? t("opf.repairUntil") : t("opf.expected"), fmtDate(o.expectedAt)] : null,
    o.vendor ? [t("opf.vendor"), o.vendor] : null,
    o.cost ? [o.kind === "receive" ? t("rcv.costEach") : t("opf.costTotal"), moneyEl(o.cost)] : null,
    o.state ? [t("opf.resultState"), badge(o.state)] : null,
    "holderId" in o && o.holderId !== undefined ? [t("unit.holder"), empName(o.holderId) || t("unit.noHolder")] : null,
    o.roomId ? [t("unit.room"), roomName(o.roomId)] : null,
    o.accepted ? [t("op.acceptedBy"), PERSON(o.accepted.by, o.accepted.at)] : null,
    o.decision ? [o.status === "done" ? t("op.approvedBy") : t("op.rejectedBy"), PERSON(o.decision.by, o.decision.at)] : null,
    o.cancelled ? [t("op.cancelledBy"), PERSON(o.cancelled.by, o.cancelled.at)] : null,
    o.finished ? [t("aud.finishedBy"), PERSON(o.finished.by, o.finished.at)] : null,
  ].filter(Boolean);

  // Next step, if this operation waits for one.
  const next = [];
  if (o.kind === "transfer" && o.status === "in_transit") {
    if (can("accept") && inScope(o.toSiteId)) next.push(acceptBox(o, units, reload));
    if (can("transfer") && inScope(o.siteId)) next.push(h("div", { class: "row" }, h("button", { class: "btn danger-ghost", onclick: async () => {
      if (!(await confirmDialog(t("op.cancelQ"), { danger: true, ok: t("op.cancelTransfer") }))) return;
      if (await act(() => books("POST", `ops/${id}/cancel`, {}), t("op.cancelled"))) reload();
    } }, icon("undo", "sm"), t("op.cancelTransfer"))));
  }
  if (o.kind === "dispose" && o.status === "pending") {
    if (can("dispose_approve")) {
      const own = o.by.id === S.me.user.id && S.boot.settings.disposeFourEyes && S.me.user.kind !== "admin";
      next.push(own ? h("div", { class: "note warn" }, icon("shield", "sm"), t("op.waitOther"))
        : h("div", { class: "card stack" }, h("h2", {}, t("op.decision")), h("p", { class: "muted small" }, t("op.decisionText")),
          h("div", { class: "row" },
            h("button", { class: "btn danger", onclick: async () => {
              let b = {};
              if (P("approve", "note")) {
                const note = h("textarea", { rows: 3, required: true, placeholder: t("ph.approveNote") });
                const r = await formDialog(t("op.approve"), h("div", { class: "stack" }, h("p", {}, t("op.approveQ", { n: tn("n.units", units.length) })), field(t("op.decisionNote"), note, { req: true })), () => note.value.trim() || undefined, { ok: t("op.approve"), danger: true });
                if (!r) return;
                b = { note: r };
              } else if (!(await confirmDialog(t("op.approveQ", { n: tn("n.units", units.length) }), { danger: true, ok: t("op.approve") }))) return;
              if (await act(() => books("POST", `ops/${id}/approve`, b), t("op.approved"))) reload();
            } }, icon("check", "sm"), t("op.approve")),
            h("button", { class: "btn", onclick: async () => {
              const note = h("textarea", { rows: 3, required: true, placeholder: t("ph.rejectNote") });
              const r = await formDialog(t("op.reject"), field(t("op.note"), note, { req: true }), () => note.value.trim() || undefined, { ok: t("op.reject") });
              if (r && await act(() => books("POST", `ops/${id}/reject`, { note: r }), t("op.rejected"))) reload();
            } }, t("op.reject")))));
    } else next.push(h("div", { class: "note warn" }, icon("clock", "sm"), t("op.waitApprover")));
  }
  if (o.kind === "audit" && o.status === "open" && can("audit")) next.push(auditBox(o, units, reload));

  const notes = [o.note && [t("op.note"), o.note], o.accepted?.note && [t("op.acceptNote"), o.accepted.note], o.decision?.note && [t("op.decisionNote"), o.decision.note], o.cancelled?.note && [t("op.note"), o.cancelled.note]].filter(Boolean);
  const lines = new Map((o.accepted?.lines ?? []).map((l) => [l.id, l.ok]));
  const found = new Set(o.found ?? []);

  page.append(
    h("div", { class: "crumbs" }, h("a", { href: "#/ops" }, t("nav.ops")), h("span", { class: "sep" }, "›"), `№ ${o.no}`),
    h("div", { class: "page-head" },
      h("div", { class: "stack tight" }, h("div", { class: "row" }, h("h1", {}, t(`op.${o.kind}`)), opBadge(o.status)), h("div", { class: "muted" }, `№ ${o.no} · ${fmtDate(o.at, true)}`), flow),
      h("div", { class: "actions" }, h("a", { class: "btn", href: `#/ops/${o.id}/print` }, icon("print", "sm"), t("op.act")))),
    ...next,
    h("div", { class: "cols-2-1" },
      h("div", { class: "card flush" }, h("div", { class: "card-head" }, h("h2", {}, t("opf.units")), h("span", { class: "small muted" }, tn("n.units", units.length))),
        h("div", { class: "table-wrap" }, h("table", { class: "t" },
          h("thead", {}, h("tr", {}, h("th", {}, t("unit.invNo")), h("th", {}, t("unit.model")), h("th", {}, "S/N"), h("th", { class: "right" }, t("unit.cost")), o.accepted || o.kind === "audit" ? h("th", {}, t("op.result")) : null)),
          h("tbody", {}, units.map((u) => h("tr", { class: "link", onclick: () => go(`#/units/${u.id}`) },
            h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", {}, L(u.model) || mdlName(u.modelId)), h("td", { class: "small muted" }, u.serial || "—"), h("td", { class: "right" }, moneyEl(u.cost)),
            o.accepted ? h("td", {}, lines.get(u.id) === false ? h("span", { class: "badge bad" }, t("op.notArrived")) : h("span", { class: "badge good" }, t("op.arrived"))) : null,
            o.kind === "audit" ? h("td", {}, auditMark(o, u, found)) : null)))))),
      h("div", { class: "stack" },
        h("div", { class: "card" }, h("h2", { style: "margin-bottom:12px" }, t("op.details")), h("div", { class: "facts", style: "grid-template-columns:1fr" }, facts.map(([k, v]) => h("div", { class: "fact" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v))))),
        notes.length ? h("div", { class: "card stack tight" }, notes.map(([k, v]) => h("div", {}, h("div", { class: "small muted" }, k), h("p", {}, v)))) : null,
        photosCard(t("op.photos"), o.photos ?? (o.photo ? [o.photo] : [])),
        photosCard(t("op.acceptPhotos"), o.accepted?.photos),
        photosCard(t("aud.photos"), o.finished?.photos))));
  return page;
}

const photosCard = (title, ids) => (ids?.length ? h("div", { class: "card stack tight" }, h("h2", {}, title), gallery(ids)) : null);

function auditMark(o, u, found) {
  if (o.status === "done") {
    if (o.finished?.missing?.includes(u.id)) return h("span", { class: "badge bad" }, t("aud.missing"));
    if (o.finished?.recovered?.includes(u.id)) return h("span", { class: "badge good" }, t("aud.recovered"));
    return h("span", { class: "badge good" }, t("aud.found"));
  }
  if ((o.extra ?? []).includes(u.id)) return h("span", { class: "badge warn" }, t("aud.extra"));
  return found.has(u.id) ? h("span", { class: "badge good" }, t("aud.found")) : h("span", { class: "badge mute", "data-aud": u.id }, t("aud.notYet"));
}

function acceptBox(o, units, reload) {
  const missing = new Set();
  let state = S.boot.settings.acceptState;
  const seg = h("div", { class: "seg" });
  const drawSeg = () => seg.replaceChildren(...["in_service", "in_stock"].map((s) => h("button", { type: "button", class: s === state ? "on" : "", onclick: () => { state = s; drawSeg(); } }, t(`state.${s}`))));
  drawSeg();
  const note = h("input", { placeholder: t("ph.acceptNote") });
  const photos = photosInput({ required: P("accept", "photo") });
  const sum = h("span", {});
  const drawSum = () => { sum.textContent = missing.size ? t("op.acceptPartial", { ok: units.length - missing.size, miss: missing.size }) : t("op.acceptAll", { n: tn("n.units", units.length) }); };
  drawSum();
  return h("div", { class: "card stack", style: "border-color:var(--accent)" },
    h("div", {}, h("h2", {}, t("op.acceptTitle", { site: siteName(o.toSiteId) })), h("p", { class: "muted small", style: "margin-top:4px" }, t("op.acceptText"))),
    h("div", { class: "picker", style: "max-height:300px" }, h("table", { class: "t" }, h("tbody", {}, units.map((u) => {
      const cb = h("input", { type: "checkbox", checked: true, onchange: () => { cb.checked ? missing.delete(u.id) : missing.add(u.id); cb.closest("tr").classList.toggle("sel", !cb.checked); drawSum(); } });
      return h("tr", {}, h("td", { class: "chk" }, cb), h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", {}, L(u.model) || mdlName(u.modelId)), h("td", { class: "small muted" }, u.serial || ""));
    })))),
    h("div", { class: "form-grid" }, field(t("op.acceptState"), seg), field(t("op.acceptNote"), note, { req: P("accept", "note") }),
      field(t("op.acceptPhotos"), photos.el, { wide: true, req: P("accept", "photo"), hint: t("op.acceptPhotosHint") })),
    h("div", { class: "result" }, icon("check"), sum),
    h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary lg", onclick: async () => {
      if (P("accept", "photo") && !photos.count()) return toast(t("err.protocol", { field: t("pf.photo") }), true);
      if (missing.size && !(await confirmDialog(t("op.missingQ", { n: missing.size }), { danger: true }))) return;
      if (await act(async () => books("POST", `ops/${o.id}/accept`, { missing: [...missing], state, note: note.value, photos: await photos.value() }), t("op.acceptedOk"))) reload();
    } }, icon("check"), t("op.accept"))));
}

function auditBox(o, units, reload) {
  const found = new Set(o.found ?? []);
  const code = h("input", { placeholder: t("aud.scanPh"), autocomplete: "off", autofocus: true });
  const msg = h("div", { class: "small" });
  const progress = h("div", { class: "stack-bar", style: "height:10px" });
  const count = h("b", {});
  const drawProgress = () => {
    const n = o.unitIds.filter((x) => found.has(x)).length;
    progress.replaceChildren(h("i", { class: "c-in_service", style: `flex:${n}` }), h("i", { style: `flex:${o.unitIds.length - n};background:transparent` }));
    count.textContent = t("aud.progress", { n, total: o.unitIds.length });
  };
  drawProgress();
  /** Without network the code is matched here and the mark waits in the browser. */
  const offlineMark = (value) => {
    const c = value.toLowerCase();
    const u = units.find((x) => x.invNo.toLowerCase() === c || (x.serial && x.serial.toLowerCase() === c));
    enqueue(o.id, { code: value });
    if (u && o.unitIds.includes(u.id)) found.add(u.id);
    drawProgress();
    offNote.textContent = t("off.waiting", { n: queued(o.id).length });
    return u ? `⏳ ${u.invNo}` : t("off.unknown", { code: value });
  };
  const offNote = h("div", { class: "small", style: "color:var(--warn)" }, queued(o.id).length ? t("off.waiting", { n: queued(o.id).length }) : "");
  const mark = async (value) => {
    let r;
    try { r = await books("POST", `ops/${o.id}/mark`, { code: value }); }
    catch (e) { if (isOffline(e)) return offlineMark(value); throw e; }
    if (o.unitIds.includes(r.hit)) found.add(r.hit);
    o.found = [...found];
    drawProgress();
    document.querySelectorAll("[data-aud]").forEach((el) => { if (found.has(el.dataset.aud)) el.replaceWith(h("span", { class: "badge good" }, t("aud.found"))); });
    const u = units.find((x) => x.id === r.hit);
    return o.unitIds.includes(r.hit) ? `✓ ${u ? `${u.invNo} · ${L(u.model)}` : value}` : t("aud.notExpected", { code: value });
  };
  const camera = h("button", { type: "button", class: "btn", onclick: () => scanDialog({ title: t("aud.title", { site: siteName(o.siteId) }), hint: t("aud.cameraHint"), onCode: async (c) => { try { return await mark(c); } catch (x) { return t(x.code ?? "err.server", x.params); } } }) }, icon("camera", "sm"), t("aud.camera"));
  code.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter" || !code.value.trim()) return;
    e.preventDefault();
    try {
      if (!navigator.onLine) { msg.textContent = offlineMark(code.value.trim()); code.value = ""; return; }
      const r = await books("POST", `ops/${o.id}/mark`, { code: code.value.trim() });
      const u = units.find((x) => x.id === r.hit);
      if (o.unitIds.includes(r.hit)) { found.add(r.hit); msg.innerHTML = ""; msg.append(h("span", { style: "color:var(--good)" }, "✓ ", u ? `${u.invNo} · ${L(u.model)}` : code.value)); }
      else { msg.innerHTML = ""; msg.append(h("span", { style: "color:var(--warn)" }, t("aud.notExpected", { code: code.value }))); }
      o.found = [...found];
      code.value = "";
      drawProgress();
      document.querySelectorAll("[data-aud]").forEach((el) => { if (found.has(el.dataset.aud)) el.replaceWith(h("span", { class: "badge good" }, t("aud.found"))); });
    } catch (x) { msg.innerHTML = ""; msg.append(h("span", { style: "color:var(--bad)" }, t(x.code ?? "err.server", x.params))); code.select(); }
  });
  return h("div", { class: "card stack", style: "border-color:var(--accent)" },
    h("div", {}, h("h2", {}, t("aud.title", { site: siteName(o.siteId) })), h("p", { class: "muted small", style: "margin-top:4px" }, t("aud.text"))),
    h("div", { class: "row" }, h("div", { style: "flex:1;min-width:240px" }, code), camera, count), progress, msg, offNote,
    h("details", {}, h("summary", { class: "small", style: "cursor:pointer" }, t("aud.manual")),
      h("div", { class: "picker", style: "margin-top:8px;max-height:300px" }, h("table", { class: "t" }, h("tbody", {}, units.filter((u) => o.unitIds.includes(u.id)).map((u) => {
        const cb = h("input", { type: "checkbox", checked: found.has(u.id), onchange: async () => {
          const r = await act(() => books("POST", `ops/${o.id}/mark`, cb.checked ? { found: [u.id] } : { unfound: [u.id] }));
          if (!r) { cb.checked = !cb.checked; return; }
          cb.checked ? found.add(u.id) : found.delete(u.id);
          drawProgress();
        } });
        return h("tr", {}, h("td", { class: "chk" }, cb), h("td", {}, h("span", { class: "inv" }, u.invNo)), h("td", {}, L(u.model)), h("td", { class: "small muted" }, u.serial));
      }))))),
    h("div", { class: "row", style: "justify-content:space-between" },
      h("button", { class: "btn ghost", onclick: async () => { if (await confirmDialog(t("aud.cancelQ"))) { if (await act(() => books("POST", `ops/${o.id}/cancel`, {}))) reload(); } } }, t("aud.cancel")),
      h("button", { class: "btn primary lg", onclick: async () => {
        const miss = o.unitIds.filter((x) => !found.has(x)).length;
        let b = {};
        if (P("audit", "photo") || P("audit", "note")) {
          const ph = photosInput({ required: P("audit", "photo") });
          const note = h("textarea", { rows: 3, placeholder: t("ph.note.audit") });
          const r = await formDialog(t("aud.finish"), h("div", { class: "stack" }, h("p", {}, miss ? t("aud.finishQ", { n: miss }) : t("aud.finishAllQ")),
            field(t("op.note"), note, { req: P("audit", "note") }), field(t("aud.photos"), ph.el, { req: P("audit", "photo") })),
          async () => {
            if (P("audit", "photo") && !ph.count()) throw Object.assign(new Error("err.protocol"), { code: "err.protocol", params: { field: "photo" } });
            if (P("audit", "note") && !note.value.trim()) throw Object.assign(new Error("err.protocol"), { code: "err.protocol", params: { field: "note" } });
            return { note: note.value, photos: await ph.value() };
          }, { ok: t("aud.finish"), danger: miss > 0 });
          if (!r) return;
          b = r;
        } else if (!(await confirmDialog(miss ? t("aud.finishQ", { n: miss }) : t("aud.finishAllQ"), { danger: miss > 0, ok: t("aud.finish") }))) return;
        if (await act(() => books("POST", `ops/${o.id}/finish`, b), t("aud.finished"))) reload();
      } }, icon("check"), t("aud.finish"))));
}

// ---------- printable act ----------
export async function opPrint(route) {
  const [id] = route.params;
  const o = await books("GET", `ops/${id}`);
  const c = S.boot.settings.company ?? {};
  const units = o.units ?? [];
  const total = {};
  for (const u of units) if (u.cost?.minor) total[u.cost.cur] = (total[u.cost.cur] ?? 0) + u.cost.minor;
  const resp = (siteId) => empName(S.maps.site.get(siteId)?.responsibleId);
  const sig = (role, name, at) => ({ role, name: name || "", at });
  const signs = {
    receive: [sig(t("act.receivedBy"), o.by?.name, o.at), sig(t("act.responsible"), resp(o.siteId))],
    transfer: [sig(t("act.sent"), o.by?.name, o.at), sig(t("act.responsibleFrom"), resp(o.siteId)), sig(t("act.carrier"), [o.carrier, o.vehicle].filter(Boolean).join(" · ")), sig(t("act.received"), o.accepted?.by?.name, o.accepted?.at), sig(t("act.responsibleTo"), resp(o.toSiteId))],
    assign: [sig(t("act.handed"), o.by?.name, o.at), sig(t("act.receivedBy"), o.holderId ? empName(o.holderId) : "")],
    commission: [sig(t("act.handed"), o.by?.name, o.at), sig(t("act.responsible"), resp(o.siteId))],
    repair: [sig(t("act.handed"), o.by?.name, o.at), sig(t("act.contractor"), o.vendor)],
    repair_done: [sig(t("act.contractor"), o.vendor), sig(t("act.receivedBy"), o.by?.name, o.at)],
    service: [sig(t("act.contractor"), o.vendor), sig(t("act.checked"), o.by?.name, o.at)],
    dispose: [sig(t("act.requested"), o.by?.name, o.at), sig(t("act.commission"), ""), sig(t("act.commission"), ""), sig(t("act.approved"), o.decision?.by?.name, o.decision?.at), sig(t("act.responsible"), resp(o.siteId))],
    audit: [sig(t("act.chair"), o.by?.name, o.at), sig(t("act.commission"), o.finished?.by?.name, o.finished?.at), sig(t("act.commission"), ""), sig(t("act.responsible"), resp(o.siteId))],
  }[o.kind] ?? [sig(t("act.handed"), o.by?.name, o.at), sig(t("act.received"), "")];
  const fmtSum = (m, cur) => `${(m / 100).toLocaleString("en", { minimumFractionDigits: 2 })} ${cur}`;
  return h("div", { class: "page" },
    h("div", { class: "row no-print" }, h("a", { class: "btn", href: `#/ops/${id}` }, icon("chevronL", "sm"), t("ui.back")), h("button", { class: "btn primary", onclick: () => window.print() }, icon("print", "sm"), t("act.print")),
      h("span", { class: "small muted" }, t("act.hint"))),
    h("div", { class: "act card" },
      h("div", { class: "meta" }, h("div", {}, h("b", {}, c.legalName || S.me.name), c.taxId ? h("div", {}, `${t("set.taxId")}: ${c.taxId}`) : null, c.address ? h("div", {}, c.address) : null),
        h("div", { style: "text-align:right" }, h("div", {}, `№ ${o.no}`), h("div", {}, fmtDate(o.at, true)))),
      h("h1", {}, t(`act.title.${o.kind}`)),
      h("p", { style: "text-align:center" }, o.kind === "transfer" ? `${siteName(o.siteId)} → ${siteName(o.toSiteId)}` : siteName(o.siteId)),
      o.reason ? h("p", {}, h("b", {}, `${t("op.reason")}: `), reasonName(o.kind === "repair_done" ? "repair" : o.kind, o.reason)) : null,
      h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "№"), h("th", {}, t("unit.invNo")), h("th", {}, t("unit.model")), h("th", {}, "S/N"), h("th", {}, t("unit.cost")), o.kind === "audit" ? h("th", {}, t("op.result")) : null)),
        h("tbody", {}, units.map((u, i) => h("tr", {}, h("td", {}, i + 1), h("td", {}, u.invNo), h("td", {}, L(u.model)), h("td", {}, u.serial || ""), h("td", {}, u.cost ? fmtSum(u.cost.minor, u.cost.cur) : ""),
          o.kind === "audit" ? h("td", {}, o.finished?.missing?.includes(u.id) ? t("aud.missing") : (o.found ?? []).includes(u.id) ? t("aud.found") : t("aud.notYet")) : null)))),
      h("p", {}, h("b", {}, t("act.total")), ` ${units.length}`, Object.keys(total).length ? ` · ${Object.entries(total).map(([cur, m]) => fmtSum(m, cur)).join(" + ")}` : ""),
      o.note ? h("p", {}, h("b", {}, `${t("op.note")}: `), o.note) : null,
      h("div", { class: "signs" }, signs.map((s) => h("div", {}, h("div", { style: "height:30px" }),
        h("div", { class: "sign" }, h("b", {}, s.role), s.name ? ` · ${s.name}` : "", " / ", t("act.signature")),
        s.at ? h("div", { class: "tiny", style: "color:#555" }, t("act.confirmed", { at: fmtDate(s.at, true) })) : null))),
      h("p", { class: "tiny", style: "margin-top:24px;color:#666" }, `${BRAND.name} · ${isoDate(Date.now())}`)));
}
void toast; void OP_STATUS;
