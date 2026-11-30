// Repair requests: a site reports a problem (with photos), the request gets a due time from its priority, someone
// takes it, it may send the unit to repair, the thread keeps every step.
import { h, icon, field, select, empty, fmtDate, ago, avatar, toast, errText, badge } from "../ui.js";
import { t, L } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, siteOptions, siteName, mdlName, inScope } from "../state.js";
import { PRIORITIES, REQUEST_OPEN, REQUEST_STATUS } from "/shared/model.js";
import { photosInput, gallery } from "../media.js";
import { P } from "./opnew.js";
import { refreshCounts } from "../app.js";

const TONE = { new: "info", assigned: "accent", in_progress: "accent", waiting: "warn", done: "good", cancelled: "mute" };
const PTONE = { urgent: "bad", high: "warn", normal: "info", low: "mute" };
export const reqBadge = (s) => h("span", { class: `badge ${TONE[s] ?? ""}` }, h("span", { class: "dot" }), t(`rq.st.${s}`));
export const prioBadge = (p) => h("span", { class: `badge ${PTONE[p] ?? ""}` }, t(`rq.p.${p}`));
const memberName = (id) => S.maps.mem.get(id)?.name ?? "—";
const contractorName = (id, list) => list.find((c) => c.id === id)?.name ?? "—";

function due(r) {
  if (!r.dueAt || !REQUEST_OPEN.includes(r.status)) return null;
  const late = r.dueAt < Date.now();
  return h("span", { class: `small${late ? " strong" : " muted"}`, style: late ? "color:var(--bad)" : "" }, late ? t("rq.overdue", { ago: ago(r.dueAt) }) : t("rq.dueIn", { at: fmtDate(r.dueAt, true) }));
}

export function requestLine(r) {
  return h("a", { class: "tl", href: `#/requests/${r.id}` },
    h("span", { class: "ic" }, icon("wrench", "sm")),
    h("span", {}, h("div", { class: "t1" }, r.title, " ", prioBadge(r.priority)),
      h("div", { class: "t2" }, `${r.no} · ${siteName(r.siteId)}${r.unitInv ? ` · ${r.unitInv}` : ""} · `, reqBadge(r.status), " ", due(r))));
}

export async function requests(route) {
  if (route.params[0] === "new") return newRequest(route);
  if (route.params[0]) return requestPage(route.params[0]);
  if (!can("request")) return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.forbidden")));
  const q = route.query;
  const params = new URLSearchParams(q);
  if (!params.has("status") && !params.has("all")) params.set("open", "1");
  const { items, total } = await books("GET", `requests?${params}`);
  const setQ = (patch) => { const n = new URLSearchParams(q); for (const [k, v] of Object.entries(patch)) if (v) n.set(k, v); else n.delete(k); go(`#/requests${n.toString() ? `?${n}` : ""}`); };
  const chip = (on, label, patch) => h("button", { class: `chip${on ? " on" : ""}`, onclick: () => setQ(patch) }, label);
  const all = q.get("all") === "1";
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("rq.title")), h("p", { class: "sub" }, t("rq.sub", { n: total }))),
      h("div", { class: "actions" }, can("request_manage") ? h("a", { class: "btn", href: "#/contractors" }, icon("users", "sm"), t("ctr.title")) : null,
        h("a", { class: "btn primary", href: "#/requests/new" }, icon("plus"), t("rq.new")))),
    h("div", { class: "card stack tight" },
      h("div", { class: "chips" },
        chip(!all && !q.get("status"), t("rq.open"), { all: "", status: "" }),
        chip(q.get("overdue") === "1", t("rq.overdueOnly"), { overdue: q.get("overdue") === "1" ? "" : "1" }),
        chip(q.get("mine") === "1", t("rq.mine"), { mine: q.get("mine") === "1" ? "" : "1" }),
        can("request_manage") ? chip(q.get("assigned") === "1", t("rq.assignedToMe"), { assigned: q.get("assigned") === "1" ? "" : "1" }) : null,
        chip(all, t("rq.all"), { all: all ? "" : "1", status: "" })),
      h("div", { class: "row" }, h("div", { style: "flex:1;min-width:200px" }, select("site", [["", t("units.allSites")], ...siteOptions((s) => inScope(s.id))], q.get("site"), { onchange: (e) => setQ({ site: e.target.value }) })))),
    h("div", { class: "card" }, items.length ? h("div", { class: "timeline" }, items.map(requestLine)) : empty("wrench", t("rq.none"), t("rq.noneText"))));
}

async function newRequest(route) {
  if (!can("request")) return h("div", { class: "page" }, h("div", { class: "note bad" }, t("err.forbidden")));
  const q = route.query;
  let preUnit = null;
  if (q.get("unit")) { try { preUnit = (await books("GET", `units/${q.get("unit")}`)).unit; } catch { /* gone */ } }
  const mySites = S.boot.sites.filter((s) => !s.archived && inScope(s.id));
  const site = select("site", [["", t("ui.choose")], ...siteOptions((s) => inScope(s.id))], preUnit?.siteId ?? q.get("site") ?? (mySites.length === 1 ? mySites[0].id : ""), { required: true });
  const unit = select("unit", [["", t("rq.noUnit")]], preUnit?.id ?? "");
  const fillUnits = async () => {
    if (!site.value) { unit.replaceChildren(h("option", { value: "" }, t("rq.noUnit"))); return; }
    const { items } = await books("GET", `units?site=${site.value}&limit=2000`);
    const cur = unit.value || preUnit?.id;
    unit.replaceChildren(h("option", { value: "" }, t("rq.noUnit")), ...items.map((u) => h("option", { value: u.id, selected: u.id === cur }, `${u.invNo} · ${mdlName(u.modelId)}`)));
  };
  site.addEventListener("change", fillUnits);
  await fillUnits();
  const title = h("input", { required: true, maxlength: 160, placeholder: t("rq.titlePh") });
  const text = h("textarea", { rows: 4, placeholder: t("rq.textPh") });
  let prio = "normal";
  const prioSeg = h("div", { class: "seg" });
  const drawPrio = () => prioSeg.replaceChildren(...PRIORITIES.map((p) => h("button", { type: "button", class: p === prio ? "on" : "", onclick: () => { prio = p; drawPrio(); dueHint.textContent = t("rq.dueHint", { h: S.boot.settings.sla[p] }); } }, t(`rq.p.${p}`))));
  const dueHint = h("span", {}, t("rq.dueHint", { h: S.boot.settings.sla.normal }));
  drawPrio();
  const photos = photosInput({ required: P("request", "photo") });
  const err = h("div", { class: "note bad hidden" });
  const btn = h("button", { class: "btn primary lg", type: "button", onclick: async () => {
    err.classList.add("hidden");
    btn.disabled = true;
    try {
      if (P("request", "photo") && !photos.count()) throw Object.assign(new Error("err.protocol"), { code: "err.protocol", params: { field: "photo" } });
      const r = await books("POST", "requests", { siteId: site.value, unitId: unit.value || null, title: title.value, text: text.value, priority: prio, photos: await photos.value() });
      await refreshCounts();
      go(`#/requests/${r.id}`);
    } catch (e) { err.textContent = errText(e); err.classList.remove("hidden"); }
    finally { btn.disabled = false; }
  } }, icon("check"), t("rq.send"));
  return h("div", { class: "page narrow" },
    h("div", { class: "crumbs" }, h("a", { href: "#/requests" }, t("rq.title")), h("span", { class: "sep" }, "›"), t("rq.new")),
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("rq.new")), h("p", { class: "sub" }, t("rq.newSub")))),
    h("div", { class: "card stack" },
      h("div", { class: "form-grid" },
        field(t("unit.site"), site, { req: true }), field(t("rq.unit"), unit, { req: P("request", "unit"), hint: t("rq.unitHint") }),
        field(t("rq.what"), title, { req: true, wide: true }), field(t("rq.details"), text, { wide: true }),
        field(t("rq.priority"), prioSeg, { hint: dueHint, wide: true }),
        field(t("op.photos"), photos.el, { wide: true, req: P("request", "photo"), hint: t("rq.photoHint") }))),
    err, h("div", { class: "row", style: "justify-content:flex-end" }, h("a", { class: "btn lg", href: "#/requests" }, t("ui.cancel")), btn));
}

async function requestPage(id) {
  const [r, ctrs] = await Promise.all([books("GET", `requests/${id}`), can("request_manage") ? books("GET", "contractors").then((x) => x.items).catch(() => []) : []]);
  const unit = r.unitId ? await books("GET", `units/${r.unitId}`).then((x) => x.unit).catch(() => null) : null;
  const manage = can("request_manage");
  const reload = () => go(`#/requests/${id}`);
  const patch = async (b, ok) => { if (await act(() => books("PATCH", `requests/${id}`, b), ok ?? t("ui.saved"))) { await refreshCounts(); reload(); } };
  const open = REQUEST_OPEN.includes(r.status);

  const evText = (e) => (e.kind === "status" ? t("rq.ev.status", { s: t(`rq.st.${e.value}`) }) : e.kind === "assignee" ? (e.value ? t("rq.ev.assignee", { name: memberName(e.value) }) : t("rq.ev.unassigned"))
    : e.kind === "contractor" ? t("rq.ev.contractor", { name: contractorName(e.value, ctrs) }) : e.kind === "priority" ? t("rq.ev.priority", { p: t(`rq.p.${e.value}`) })
      : e.kind === "op" ? h("span", {}, t("rq.ev.op"), " ", h("a", { href: `#/ops/${e.value}` }, `№ ${e.no}`)) : "");
  const thread = h("div", { class: "thread" },
    h("div", { class: "msg" }, avatar(r.createdBy.name, "sm"), h("div", { class: "grow" }, h("div", { class: "small" }, h("b", {}, r.createdBy.name), " · ", h("span", { class: "muted" }, fmtDate(r.createdAt, true))),
      r.text ? h("p", { style: "white-space:pre-wrap" }, r.text) : null, gallery(r.photos))),
    r.thread.map((m) => h("div", { class: "msg" }, avatar(m.by.name, "sm"), h("div", { class: "grow" },
      h("div", { class: "small" }, h("b", {}, m.by.name), " · ", h("span", { class: "muted" }, fmtDate(m.at, true))),
      (m.events ?? []).map((e) => h("div", { class: "small muted" }, icon("arrowR", "sm"), " ", evText(e))),
      m.text ? h("p", { style: "white-space:pre-wrap" }, m.text) : null, gallery(m.photos)))));

  // Reply with text and photos.
  const reply = h("textarea", { rows: 2, placeholder: t("rq.replyPh") });
  const replyPhotos = photosInput();
  const replyBox = h("div", { class: "stack tight" }, reply, replyPhotos.el, h("div", { class: "row", style: "justify-content:flex-end" },
    h("button", { class: "btn", onclick: async () => {
      if (!reply.value.trim() && !replyPhotos.count()) return;
      if (await act(async () => books("POST", `requests/${id}/comment`, { text: reply.value, photos: await replyPhotos.value() }), t("rq.sent"))) reload();
    } }, icon("check", "sm"), t("rq.reply"))));

  const side = [];
  if (manage) {
    const asg = select("assignee", [["", t("rq.nobody")], ...S.boot.members.filter((m) => m.active !== false).map((m) => [m.id, m.name])], r.assigneeId ?? "", { onchange: (e) => patch({ assigneeId: e.target.value || null }) });
    const ctr = select("contractor", [["", t("rq.noContractor")], ...ctrs.filter((c) => c.active !== false).map((c) => [c.id, c.name])], r.contractorId ?? "", { onchange: (e) => patch({ contractorId: e.target.value || null }) });
    const pr = select("priority", PRIORITIES.map((p) => [p, t(`rq.p.${p}`)]), r.priority, { onchange: (e) => patch({ priority: e.target.value }) });
    side.push(h("div", { class: "card stack" }, h("h2", {}, t("rq.manage")),
      field(t("rq.assignee"), asg), field(t("rq.contractor"), ctr, { hint: h("a", { href: "#/contractors" }, t("ctr.title")) }), field(t("rq.priority"), pr),
      h("div", { class: "row" }, REQUEST_STATUS.filter((s) => s !== r.status && !["new", "assigned"].includes(s)).map((s) => h("button", { class: `btn sm${s === "done" ? " primary" : ""}`, onclick: async () => {
        const note = reply.value.trim();
        if (s === "done" && !note && !r.thread.some((m) => m.text)) { toast(t("err.closeNote"), true); reply.focus(); return; }
        await patch({ status: s, note, photos: await replyPhotos.value() });
      } }, t(`rq.to.${s}`)))),
      unit && can("repair") && ["in_stock", "in_service"].includes(unit.state) && open ? h("button", { class: "btn", onclick: async () => { const x = await act(() => books("POST", `requests/${id}/repair`, {}), t("rq.toRepairDone")); if (x) go(`#/ops/${x.op.id}`); } }, icon("wrench", "sm"), t("rq.toRepair")) : null));
  } else if (r.createdBy.id === S.me.user.id && r.status === "new") {
    side.push(h("button", { class: "btn ghost", onclick: () => patch({ status: "cancelled" }, t("rq.cancelled")) }, t("rq.cancelMine")));
  }
  return h("div", { class: "page" },
    h("div", { class: "crumbs" }, h("a", { href: "#/requests" }, t("rq.title")), h("span", { class: "sep" }, "›"), r.no),
    h("div", { class: "page-head" }, h("div", { class: "stack tight" }, h("div", { class: "row" }, h("h1", {}, r.title), reqBadge(r.status), prioBadge(r.priority)),
      h("div", { class: "muted" }, `${r.no} · ${siteName(r.siteId)}`, unit ? h("span", {}, " · ", h("a", { href: `#/units/${unit.id}` }, `${unit.invNo} · ${mdlName(unit.modelId)}`), " ", badge(unit.state)) : null), due(r))),
    h("div", { class: "cols-2-1" },
      h("div", { class: "card stack" }, thread, replyBox),
      h("div", { class: "stack" }, ...side,
        h("div", { class: "card" }, h("div", { class: "facts", style: "grid-template-columns:1fr" },
          h("div", { class: "fact" }, h("div", { class: "k" }, t("rq.assignee")), h("div", { class: "v" }, r.assigneeId ? memberName(r.assigneeId) : "—")),
          h("div", { class: "fact" }, h("div", { class: "k" }, t("rq.due")), h("div", { class: "v" }, r.dueAt ? fmtDate(r.dueAt, true) : "—")),
          r.closedAt ? h("div", { class: "fact" }, h("div", { class: "k" }, t("rq.closed")), h("div", { class: "v" }, fmtDate(r.closedAt, true))) : null,
          r.opIds.length ? h("div", { class: "fact" }, h("div", { class: "k" }, t("rq.ops")), h("div", { class: "v" }, r.opIds.map((o) => h("a", { href: `#/ops/${o}`, style: "margin-right:8px" }, t("op.repair"))))) : null)))));
}
void L;
