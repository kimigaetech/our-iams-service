// The business logic of the books, the same on the server (SQLite) and in the browser (IndexedDB, `demo`).
//
//   handle(store, ctx, method, path, body) → JSON-able result, or throws Fail.
//
// store: { list(coll), get(coll, id), put(coll, doc), del(coll, id), tx(fn) }.
// ctx:   { user: { id, name, kind, perms, sites }, now, newId() }.
// Every change of a unit's state goes through an operation, which stays in the journal.

import { ACTIVE, DEFAULT_SETTINGS, DEFAULT_PROTOCOL, OPS, cleanPerms, SITE_KINDS, ROOM_KINDS, FIELD_TYPES, STATES, PROTOCOL, MAX_PHOTOS, L, permsOf,
  PRIORITIES, REQUEST_STATUS, REQUEST_OPEN, CONTRACTOR_KINDS, ASSET_KINDS, SECRET_FIELDS } from "./model.js";
import { index, subtree, serviceDaysOf } from "./tree.js";
import { noticeFor, NOTICE_KINDS, PRIORITY_L, STATUS_L, ASSET_L } from "./notices.js";

export class Fail extends Error {
  constructor(status, code, params = {}) { super(code); this.status = status; this.code = code; this.params = params; }
}
const bad = (code, params) => new Fail(400, code, params);
const DAY = 86400000;

const clean = (s, max = 500) => (s == null ? "" : String(s).trim().slice(0, max));
const num = (v) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const l10n = (v, max = 200) => {
  if (typeof v === "string") return { ka: clean(v, max) };
  const out = {};
  for (const k of ["ka", "en", "ru"]) if (v?.[k]) out[k] = clean(v[k], max);
  return out;
};
const hasText = (v) => Object.values(v ?? {}).some(Boolean);
const dateMs = (v) => { if (!v) return null; const t = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(t) ? t : null; };

export async function settingsOf(store) {
  const s = (await store.get("settings", "main")) ?? {};
  return { ...structuredClone(DEFAULT_SETTINGS), ...s, map: { ...DEFAULT_SETTINGS.map, ...(s.map ?? {}) }, company: { ...DEFAULT_SETTINGS.company, ...(s.company ?? {}) }, reasons: { ...DEFAULT_SETTINGS.reasons, ...(s.reasons ?? {}) }, security: { ...DEFAULT_SETTINGS.security, ...(s.security ?? {}) },
    protocol: s.protocol ?? DEFAULT_PROTOCOL, templates: Array.isArray(s.templates) ? s.templates : structuredClone(DEFAULT_SETTINGS.templates), depreciation: { ...DEFAULT_SETTINGS.depreciation, ...(s.depreciation ?? {}) }, sla: { ...DEFAULT_SETTINGS.sla, ...(s.sla ?? {}) } };
}

async function nextSeq(store, key) {
  const c = (await store.get("counters", "main")) ?? { id: "main" };
  c[key] = (c[key] ?? 0) + 1;
  await store.put("counters", c);
  return c[key];
}

function fillPattern(pattern, { seq, site, cls, now }) {
  const d = new Date(now);
  return pattern
    .replace(/\{seq(?::(\d))?\}/g, (_, n) => String(seq).padStart(Number(n || 1), "0"))
    .replace(/\{site\}/g, site?.code || "S")
    .replace(/\{class\}/g, (cls?.code || cls?.key || "EQ").toUpperCase())
    .replace(/\{yyyy\}/g, String(d.getUTCFullYear()))
    .replace(/\{yy\}/g, String(d.getUTCFullYear()).slice(2));
}

/** Parses "a/b/c?x=1" into parts and query. */
function parse(path) {
  const [p, q = ""] = path.split("?");
  return { parts: p.split("/").filter(Boolean), query: new URLSearchParams(q) };
}

export async function handle(store, ctx, method, path, body = {}) {
  const { parts, query } = parse(path);
  const [res, id, sub] = parts;
  const settings = await settingsOf(store);
  const perms = permsOf(ctx.user);
  const need = (p) => { if (!perms.has(p)) throw new Fail(403, "err.forbidden", { perm: p }); };
  const inScope = (siteId) => !ctx.user.sites?.length || ctx.user.sites.includes(siteId);
  const needSite = (siteId) => { if (!inScope(siteId)) throw new Fail(403, "err.siteScope"); };
  const M = method.toUpperCase();
  ctx.out ??= { notices: [], events: [] };
  const C = { store, ctx, settings, perms, need, needSite, inScope };

  switch (res) {
    case "boot": return boot(C);
    case "settings": if (M === "PUT") { need("settings"); return putSettings(C, body); } break;
    case "prefs": if (M === "PUT") return putPrefs(C, body); break;
    case "dashboard": return dashboard(C);
    case "units":
      if (M === "GET" && !id) return listUnits(C, query);
      if (M === "GET") return getUnit(C, id);
      if (M === "PATCH") return patchUnit(C, id, body);
      break;
    case "ops":
      if (M === "GET" && !id) return listOps(C, query);
      if (M === "GET") return getOp(C, id);
      if (M === "POST" && !id) return store.tx(() => createOp(C, body));
      if (M === "POST" && sub) return store.tx(() => opAction(C, id, sub, body));
      break;
    case "classes": return crud(C, "classes", M, id, body, "catalog", classDoc, classCheckDelete);
    case "models": return crud(C, "models", M, id, body, "catalog", modelDoc, modelCheckDelete);
    case "sites": return crud(C, "sites", M, id, body, "sites", siteDoc, siteCheckDelete);
    case "rooms":
      if (M === "PUT" && sub === "layout") { need("sites"); return putLayout(C, id, body); }
      return crud(C, "rooms", M, id, body, "sites", roomDoc, roomCheckDelete);
    case "employees": return crud(C, "employees", M, id, body, "people", employeeDoc, employeeCheckDelete);
    case "contractors": return crud(C, "contractors", M, id, body, "people", contractorDoc, async () => {});
    case "requests": return M === "GET" ? requests(C, M, id, sub, body, query) : store.tx(() => requests(C, M, id, sub, body, query));
    case "assets": return assets(C, M, id, sub, body);
    case "members": return members(C, M, id, body);
    case "sample":
      // Sample data to try everything: fill once, remove in one step.
      if (M === "GET") { const g = await import("./generator.js"); return { present: await g.hasSample(store) }; }
      if (M === "POST") {
        need("settings");
        const g = await import("./generator.js");
        if (body.action === "remove") return store.tx(() => g.removeSample(store));
        if (await g.hasSample(store)) throw bad("err.samplePresent");
        return store.tx(() => g.fillSample(store, { by: ctx.user, newId: ctx.newId, now: ctx.now }));
      }
      break;
    case "notices":
      if (M === "GET") return listNotices(C, query);
      if (M === "POST" && id === "read") return readNotices(C, body);
      break;
    case "changes": if (M === "GET") { need("history"); return listChanges(C, query); } break;
    case "reports": if (M === "GET") { need("export"); return report(C, id, query); } break;
    case "export": need("export"); return exportAll(store);
    case "import":
      if (M === "POST" && id === "units") { need("receive"); return store.tx(() => importUnits(C, body)); }
      if (M === "POST") { need("settings"); if (ctx.user.kind !== "admin") throw new Fail(403, "err.adminOnly"); return store.tx(() => importAll(store, body)); } break;
  }
  if (name === "costs") {
    // Per unit: what repairs and maintenance cost in the period (an operation's cost is shared by its units)
    // and how many days it spent under repair.
    const per = new Map();
    const at = (id) => { if (!per.has(id)) per.set(id, { unitId: id, repairs: 0, services: 0, repairCost: {}, serviceCost: {}, partsCost: {}, downDays: 0 }); return per.get(id); };
    const add = (bag, m, n) => { if (m?.minor) bag[m.cur] = (bag[m.cur] ?? 0) + Math.round(m.minor / n); };
    const ops = (await store.list("ops")).filter((o) => o.at < to).sort((a, b) => a.at - b.at);
    const openRepair = new Map();
    for (const o of ops) {
      const n = o.unitIds?.length || 1;
      if (o.kind === "repair") for (const id of o.unitIds) openRepair.set(id, o.at);
      if (o.kind === "repair_done") for (const id of o.unitIds) {
        const start = openRepair.get(id);
        openRepair.delete(id);
        if (o.at < from) continue;
        const x = at(id);
        x.repairs++;
        add(x.repairCost, o.cost, n);
        if (start) x.downDays += Math.max(0, (o.at - Math.max(start, from)) / DAY);
      }
      if (o.kind === "service" && o.at >= from) for (const id of o.unitIds) {
        const x = at(id);
        x.services++;
        add(x.serviceCost, o.cost, n);
        for (const p of o.parts ?? []) add(x.partsCost, p.cost ? { minor: p.cost.minor * (p.qty || 1), cur: p.cost.cur } : null, n);
      }
    }
    // Still under repair at the end of the period.
    for (const [id, start] of openRepair) at(id).downDays += Math.max(0, (Math.min(to, ctx.now) - Math.max(start, from)) / DAY);
    for (const x of per.values()) x.downDays = Math.round(x.downDays * 10) / 10;
    return { rows: [...per.values()] };
  }
  throw new Fail(404, "err.notFound");
}

// ---------- boot, settings, prefs ----------

async function boot({ store, ctx, settings, perms }) {
  const [classes, models, sites, rooms, employees, members, prefs] = await Promise.all([
    store.list("classes"), store.list("models"), store.list("sites"), store.list("rooms"), store.list("employees"), store.list("members"),
    store.get("prefs", ctx.user.id),
  ]);
  return {
    settings, perms: [...perms], classes, models, sites, rooms, employees,
    members: members.map(({ id, name, kind, sites, active, pending, employeeId }) => ({ id, name, kind, sites, active, pending, employeeId })),
    prefs: prefs ?? { id: ctx.user.id, blocks: null },
  };
}

async function putSettings(C, b) {
  const { store, settings } = C;
  const s = { ...settings };
  if (b.currency) s.currency = clean(b.currency, 3).toUpperCase();
  if (b.invPattern != null) { if (!/\{seq(:\d)?\}/.test(b.invPattern)) throw bad("err.invPattern"); s.invPattern = clean(b.invPattern, 60); }
  for (const k of ["receiveState", "acceptState"]) if (b[k] && ["in_stock", "in_service"].includes(b[k])) s[k] = b[k];
  for (const k of ["transferNeedsAccept", "disposeNeedsApproval", "disposeFourEyes", "disposePhoto"]) if (k in b) s[k] = !!b[k];
  for (const k of ["serviceDays", "warrantyWarnDays"]) if (k in b) s[k] = Math.max(0, Math.round(num(b[k]) ?? s[k]));
  if (b.reasons) {
    s.reasons = { ...s.reasons };
    for (const [k, list] of Object.entries(b.reasons)) if (Array.isArray(list)) s.reasons[k] = list.filter((r) => r?.id && hasText(l10n(r))).map((r) => ({ id: clean(r.id, 40), ...l10n(r) }));
  }
  if (Array.isArray(b.templates)) s.templates = b.templates.filter((x) => x?.id && hasText(l10n(x.name))).slice(0, 40)
    .map((x) => ({ id: clean(x.id, 40), name: l10n(x.name, 80), perms: cleanPerms(x.perms), sites: Array.isArray(x.sites) ? x.sites.filter((v) => typeof v === "string") : [] }));
  if (b.map) s.map = { ...s.map, provider: b.map.provider === "google" ? "google" : "osm", googleKey: clean(b.map.googleKey ?? s.map.googleKey, 120), center: Array.isArray(b.map.center) ? b.map.center.map(Number) : s.map.center, zoom: num(b.map.zoom) ?? s.map.zoom };
  if (b.company) s.company = { name: clean(b.company.name ?? s.company.name, 120), legalName: clean(b.company.legalName, 200), taxId: clean(b.company.taxId, 40), address: clean(b.company.address, 300), phone: clean(b.company.phone, 40) };
  if (b.protocol) {
    s.protocol = {};
    for (const [step, fields] of Object.entries(PROTOCOL)) if (Array.isArray(b.protocol[step])) s.protocol[step] = b.protocol[step].filter((f) => fields.includes(f));
    s.disposePhoto = (s.protocol.dispose ?? []).includes("photo");
  }
  if (b.depreciation) s.depreciation = {
    lifeYears: Math.min(100, Math.max(0.5, num(b.depreciation.lifeYears) ?? s.depreciation.lifeYears)),
    salvagePct: Math.min(90, Math.max(0, num(b.depreciation.salvagePct) ?? s.depreciation.salvagePct)),
    start: b.depreciation.start === "same_month" ? "same_month" : "next_month",
  };
  if (b.sla) s.sla = Object.fromEntries(PRIORITIES.map((p) => [p, Math.min(24 * 90, Math.max(1, Math.round(num(b.sla[p]) ?? s.sla[p])))]));
  if (b.security) s.security = { ...s.security, require2fa: !!b.security.require2fa, historyYears: Math.min(10, Math.max(1, Math.round(num(b.security.historyYears) ?? s.security.historyYears))) };
  await logChange(C, "settings", settings, s);
  await store.put("settings", { ...s, id: "main" });
  return s;
}

async function putPrefs({ store, ctx }, b) {
  const p = (await store.get("prefs", ctx.user.id)) ?? { id: ctx.user.id };
  if (Array.isArray(b.blocks)) p.blocks = b.blocks.filter((x) => typeof x?.id === "string").map((x) => ({ id: x.id, on: x.on !== false }));
  if (b.tileOrder) p.tileOrder = b.tileOrder.filter((x) => typeof x === "string");
  if (b.views) p.views = b.views.slice(0, 30).map((v) => ({ id: clean(v.id, 20), name: clean(v.name, 80), q: clean(v.q, 400) }));
  // Steps of the start page the person has looked at.
  if (b.start && typeof b.start === "object") p.start = Object.fromEntries(Object.entries(b.start).filter(([k]) => /^\w{1,20}$/.test(k)).slice(0, 20).map(([k, v]) => [k, !!v]));
  // Notices outside the site: on or off, by e-mail or Telegram, and the kinds not wanted.
  if (b.mail) p.mail = { on: b.mail.on !== false, via: b.mail.via === "telegram" ? "telegram" : "email", off: (Array.isArray(b.mail.off) ? b.mail.off : []).filter((k) => NOTICE_KINDS[k]) };
  await store.put("prefs", p);
  return p;
}

// ---------- generic reference CRUD ----------

async function crud(C, coll, M, id, body, perm, build, checkDelete) {
  const { store, need } = C;
  if (M === "GET" && !id) return { items: await store.list(coll) };
  if (M === "GET") { const d = await store.get(coll, id); if (!d) throw new Fail(404, "err.notFound"); return d; }
  need(perm);
  if (M === "POST" && !id) { const d = await build(C, body, null); await store.put(coll, d); await logChange(C, coll, null, d); return d; }
  const old = await store.get(coll, id);
  if (!old) throw new Fail(404, "err.notFound");
  if (M === "PATCH" || M === "PUT") { const d = await build(C, body, old); await store.put(coll, d); await logChange(C, coll, old, d); return d; }
  if (M === "DELETE") { await checkDelete(C, old); await store.del(coll, id); await logChange(C, coll, old, null); return { ok: true }; }
  throw new Fail(405, "err.method");
}

function fieldDefs(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.map((f) => ({
    key: clean(f.key, 40).replace(/[^\w-]/g, "_") || "f",
    label: l10n(f.label),
    type: FIELD_TYPES.includes(f.type) ? f.type : "text",
    level: f.level === "unit" ? "unit" : "model",
    required: !!f.required,
    options: f.type === "select" ? (Array.isArray(f.options) ? f.options : String(f.options ?? "").split(/[,\n]/)).map((x) => clean(x, 80)).filter(Boolean) : undefined,
  })).filter((f) => hasText(f.label) && !seen.has(f.key) && seen.add(f.key));
}

async function classDoc({ store, ctx }, b, old) {
  const d = old ? { ...old } : { id: ctx.newId(), parent: null, fields: [], sort: 0, pinned: false, createdAt: ctx.now };
  if ("name" in b) d.name = l10n(b.name);
  if (!hasText(d.name)) throw bad("err.nameRequired");
  if ("parent" in b) {
    const p = b.parent || null;
    if (p) {
      const all = await store.list("classes");
      if (!all.some((c) => c.id === p)) throw bad("err.notFound");
      if (old && subtree(all, old.id).has(p)) throw bad("err.cycle");
    }
    d.parent = p;
  }
  if ("fields" in b) d.fields = fieldDefs(b.fields);
  if ("example" in b) d.example = hasText(l10n(b.example)) ? l10n(b.example) : null;
  if ("icon" in b) d.icon = clean(b.icon, 20);
  if ("code" in b) d.code = clean(b.code, 8).toUpperCase();
  if ("pinned" in b) d.pinned = !!b.pinned;
  if ("sort" in b) d.sort = num(b.sort) ?? 0;
  if ("serviceDays" in b) d.serviceDays = num(b.serviceDays);
  if ("lifeYears" in b) d.lifeYears = num(b.lifeYears);
  d.updatedAt = ctx.now;
  return d;
}
async function classCheckDelete({ store }, c) {
  const all = await store.list("classes");
  if (all.some((x) => x.parent === c.id)) throw bad("err.classHasChildren");
  if ((await store.list("models")).some((m) => m.classId === c.id)) throw bad("err.classHasModels");
}

async function modelDoc({ store, ctx }, b, old) {
  const d = old ? { ...old } : { id: ctx.newId(), specs: {}, createdAt: ctx.now };
  if ("classId" in b) { if (!(await store.get("classes", b.classId))) throw bad("err.classRequired"); d.classId = b.classId; }
  if (!d.classId) throw bad("err.classRequired");
  if ("name" in b) d.name = l10n(b.name);
  if (!hasText(d.name)) throw bad("err.nameRequired");
  for (const k of ["maker", "sku", "supplier"]) if (k in b) d[k] = clean(b[k], 120);
  if ("specs" in b) d.specs = Object.fromEntries(Object.entries(b.specs ?? {}).map(([k, v]) => [k, typeof v === "boolean" ? v : clean(v, 200)]).filter(([, v]) => v !== ""));
  if ("dims" in b) d.dims = { w: num(b.dims?.w), d: num(b.dims?.d), h: num(b.dims?.h) };
  if ("price" in b) d.price = b.price?.minor != null ? { minor: Math.round(b.price.minor), cur: clean(b.price.cur, 3) || "GEL" } : null;
  if ("serviceDays" in b) d.serviceDays = num(b.serviceDays);
  if ("lifeYears" in b) d.lifeYears = num(b.lifeYears);
  if ("photo" in b) d.photo = b.photo || null;
  if ("note" in b) d.note = clean(b.note, 2000);
  // A kit: what this model is assembled from (a workplace = 1 computer + 2 monitors + 1 scanner).
  if ("kit" in b) d.kit = (Array.isArray(b.kit) ? b.kit : []).filter((x) => x?.modelId && x.modelId !== d.id).slice(0, 30).map((x) => ({ modelId: x.modelId, qty: Math.max(1, Math.round(num(x.qty) ?? 1)) }));
  if ("meterUnit" in b) d.meterUnit = ["hours", "cycles", "km", ""].includes(b.meterUnit) ? b.meterUnit : "";
  d.updatedAt = ctx.now;
  // Units keep their class in step with the model (filters and tiles read it from the unit).
  if (old && old.classId !== d.classId) for (const u of await store.list("units")) if (u.modelId === d.id) await store.put("units", { ...u, classId: d.classId });
  return d;
}
async function modelCheckDelete({ store }, m) {
  if ((await store.list("units")).some((u) => u.modelId === m.id)) throw bad("err.modelHasUnits");
}

async function siteDoc({ store, ctx }, b, old) {
  const d = old ? { ...old } : { id: ctx.newId(), kind: "store", createdAt: ctx.now, archived: false };
  if ("name" in b) d.name = l10n(b.name);
  if (!hasText(d.name)) throw bad("err.nameRequired");
  if ("kind" in b) d.kind = SITE_KINDS.includes(b.kind) ? b.kind : "other";
  if ("code" in b) {
    d.code = clean(b.code, 10).toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (d.code && (await store.list("sites")).some((s) => s.code === d.code && s.id !== d.id)) throw bad("err.codeTaken", { code: d.code });
  }
  for (const k of ["address", "city", "region", "phone", "hours"]) if (k in b) d[k] = clean(b[k], 300);
  if ("lat" in b) d.lat = num(b.lat);
  if ("lng" in b) d.lng = num(b.lng);
  if ("area" in b) d.area = num(b.area);
  if ("managerId" in b) d.managerId = b.managerId || null;
  // The person who answers for the property of the site (signs acts of receiving, shipment, audit).
  if ("responsibleId" in b) d.responsibleId = b.responsibleId || null;
  if ("archived" in b) d.archived = !!b.archived;
  if ("note" in b) d.note = clean(b.note, 2000);
  d.updatedAt = ctx.now;
  return d;
}
async function siteCheckDelete({ store }, s) {
  if ((await store.list("units")).some((u) => u.siteId === s.id)) throw bad("err.siteHasUnits");
  for (const r of await store.list("rooms")) if (r.siteId === s.id) await store.del("rooms", r.id);
}

async function roomDoc({ store, ctx }, b, old) {
  const d = old ? { ...old } : { id: ctx.newId(), kind: "hall", w: 2000, h: 1200, createdAt: ctx.now };
  if ("siteId" in b) { if (!(await store.get("sites", b.siteId))) throw bad("err.siteRequired"); d.siteId = b.siteId; }
  if (!d.siteId) throw bad("err.siteRequired");
  if ("name" in b) d.name = l10n(b.name);
  if (!hasText(d.name)) throw bad("err.nameRequired");
  if ("kind" in b) d.kind = ROOM_KINDS.includes(b.kind) ? b.kind : "other";
  if ("floor" in b) d.floor = clean(b.floor, 20);
  // Position of the room on the plan of its floor, in the units of its size (centimetres).
  if ("fx" in b) d.fx = num(b.fx);
  if ("fy" in b) d.fy = num(b.fy);
  if ("w" in b) d.w = Math.min(100000, Math.max(100, num(b.w) ?? d.w));
  if ("h" in b) d.h = Math.min(100000, Math.max(100, num(b.h) ?? d.h));
  if ("grid" in b) d.grid = Math.max(5, num(b.grid) ?? 50);
  if ("zones" in b) d.zones = Array.isArray(b.zones) ? b.zones.slice(0, 200).map((z) => ({ id: clean(z.id, 20), label: clean(z.label, 80), x: num(z.x), y: num(z.y), w: num(z.w), h: num(z.h) })) : [];
  d.updatedAt = ctx.now;
  return d;
}
async function roomCheckDelete({ store }, r) {
  for (const u of await store.list("units")) if (u.roomId === r.id) await store.put("units", { ...u, roomId: null, pos: null });
}

async function employeeDoc({ ctx }, b, old) {
  const d = old ? { ...old } : { id: ctx.newId(), active: true, createdAt: ctx.now };
  if ("name" in b) d.name = clean(b.name, 120);
  if (!d.name) throw bad("err.nameRequired");
  for (const k of ["position", "phone", "email", "personalNo", "note"]) if (k in b) d[k] = clean(b[k], 200);
  if ("siteId" in b) d.siteId = b.siteId || null;
  if ("active" in b) d.active = !!b.active;
  d.updatedAt = ctx.now;
  return d;
}
async function employeeCheckDelete({ store }, e) {
  if ((await store.list("units")).some((u) => u.holderId === e.id && u.state !== "disposed")) throw bad("err.employeeHoldsUnits");
}

async function putLayout({ store, ctx }, roomId, b) {
  const room = await store.get("rooms", roomId);
  if (!room) throw new Fail(404, "err.notFound");
  const items = new Map((b.items ?? []).map((x) => [x.unitId, x]));
  for (const u of await store.list("units")) {
    const it = items.get(u.id);
    if (it) {
      if (u.siteId !== room.siteId) continue;
      await store.put("units", { ...u, roomId, pos: { x: num(it.x) ?? 0, y: num(it.y) ?? 0, r: num(it.r) ?? 0, w: num(it.w), d: num(it.d) }, updatedAt: ctx.now });
    } else if (u.roomId === roomId && u.pos && (b.removed ?? []).includes(u.id)) {
      await store.put("units", { ...u, pos: null, updatedAt: ctx.now });
    }
  }
  if (b.zones) await store.put("rooms", { ...room, zones: b.zones, updatedAt: ctx.now });
  return { ok: true };
}

// ---------- accounts: administrators and staff ----------

// The server keeps the sign-in (login, password, e-mail, Telegram) and creates the account before the core
// adds its record here; the record holds what the account may do. A sign-up waiting for approval is
// `pending` with no permissions until an administrator approves it.
const LOGIN_RE = /^[a-z0-9][a-z0-9._-]{1,39}$/;
async function members(C, M, id, b) {
  const { store, ctx, need } = C;
  if (M === "GET") return { items: await store.list("members") };
  need("users");
  const all = await store.list("members");
  const admins = (except) => all.filter((m) => m.kind === "admin" && m.active !== false && !m.pending && m.id !== except).length;
  const templateOf = (tid) => C.settings.templates.find((x) => x.id === tid) ?? null;
  const sitesOf = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 500) : []);
  if (M === "POST") {
    const login = clean(b.login, 40).toLowerCase();
    if (!LOGIN_RE.test(login)) throw bad("err.login");
    if (all.some((m) => m.login === login)) throw bad("err.loginTaken", { login });
    const email = clean(b.email, 200).toLowerCase() || null;
    if (email && !/^\S+@\S+\.\S+$/.test(email)) throw bad("err.email");
    const kind = b.kind === "admin" ? "admin" : "staff";
    const tpl = templateOf(b.template);
    const d = {
      id: b.id || ctx.newId(), kind, login, email, name: clean(b.name, 120) || login,
      perms: kind === "admin" ? [] : cleanPerms(b.perms ?? tpl?.perms), template: tpl?.id ?? null,
      sites: sitesOf(b.sites ?? tpl?.sites), active: true, pending: !!b.pending, employeeId: b.employeeId || null,
      createdAt: ctx.now, createdBy: ctx.user.id,
    };
    if (d.pending) {
      d.perms = [];
      notify(C, "signup_pending", null, { name: d.name, template: tpl?.name ?? "—" }, { perm: "users" }, "#/settings/users");
    }
    await store.put("members", d);
    await logChange(C, "members", null, d);
    await flushNotices(C);
    return d;
  }
  const m = await store.get("members", id);
  if (!m) throw new Fail(404, "err.notFound");
  if (M === "PATCH") {
    const d = { ...m };
    if (b.approve) {
      // Approval of a sign-up: the template asked for, or the permissions the administrator chose.
      const tpl = templateOf(b.template ?? m.template);
      d.pending = false;
      d.template = tpl?.id ?? null;
      d.perms = cleanPerms(b.perms ?? tpl?.perms ?? []);
      d.sites = sitesOf(b.sites ?? tpl?.sites ?? m.sites);
    }
    if ("kind" in b && b.kind !== m.kind) {
      if (id === ctx.user.id) throw bad("err.selfKind");
      if (m.kind === "admin" && !admins(id)) throw bad("err.lastAdmin");
      d.kind = b.kind === "admin" ? "admin" : "staff";
    }
    if ("perms" in b && !b.approve) d.perms = cleanPerms(b.perms);
    if ("template" in b && !b.approve) d.template = templateOf(b.template)?.id ?? null;
    if ("sites" in b && !b.approve) d.sites = sitesOf(b.sites);
    if ("active" in b) {
      if (!b.active && id === ctx.user.id) throw bad("err.selfKind");
      if (!b.active && m.kind === "admin" && !admins(id)) throw bad("err.lastAdmin");
      d.active = !!b.active;
    }
    if ("name" in b) d.name = clean(b.name, 120) || d.name;
    if ("email" in b) d.email = clean(b.email, 200).toLowerCase() || null;
    if ("employeeId" in b) d.employeeId = b.employeeId || null;
    if (d.kind === "admin") d.perms = [];
    await store.put("members", d);
    await logChange(C, "members", m, d);
    return d;
  }
  if (M === "DELETE") {
    if (id === ctx.user.id) throw bad("err.selfKind");
    if (m.kind === "admin" && !admins(id)) throw bad("err.lastAdmin");
    await store.del("members", id);
    await logChange(C, "members", m, null);
    return { ok: true };
  }
  throw new Fail(405, "err.method");
}

// ---------- change log ----------
// Direct edits of reference data, units, members and settings: who, when, which fields, old and new values.
// Changes of units made by operations are not repeated here: the operation journal holds them.

const NOT_TRACKED = new Set(["updatedAt", "createdAt"]);
const short = (v) => { if (v === undefined) return null; const s = JSON.stringify(v); return s && s.length > 300 ? `${s.slice(0, 300)}…` : v; };
const labelOf = (coll, d) => (coll === "units" ? d.invNo : coll === "settings" ? "" : d.name ?? d.title ?? d.no ?? d.login ?? d.email ?? "");

export async function logChange(C, coll, old, neu) {
  const { store, ctx } = C;
  const diff = {};
  if (old && neu) {
    for (const k of new Set([...Object.keys(old), ...Object.keys(neu)])) {
      if (NOT_TRACKED.has(k) || k === "id") continue;
      if (JSON.stringify(old[k] ?? null) !== JSON.stringify(neu[k] ?? null)) diff[k] = [short(old[k]), short(neu[k])];
    }
    if (!Object.keys(diff).length) return;
  }
  const doc = neu ?? old;
  await store.put("changes", {
    id: ctx.newId(), at: ctx.now, by: { id: ctx.user.id, name: ctx.user.name }, coll, docId: doc.id ?? "main",
    label: typeof labelOf(coll, doc) === "object" ? labelOf(coll, doc) : String(labelOf(coll, doc) ?? ""),
    act: !old ? "create" : !neu ? "delete" : "update", ...(old && neu ? { diff } : {}),
  });
}

async function listChanges({ store }, q) {
  let items = await store.list("changes");
  if (q.get("coll")) items = items.filter((c) => c.coll === q.get("coll"));
  if (q.get("doc")) items = items.filter((c) => c.docId === q.get("doc"));
  if (q.get("by")) items = items.filter((c) => c.by?.id === q.get("by"));
  if (q.get("from")) items = items.filter((c) => c.at >= Number(q.get("from")));
  if (q.get("to")) items = items.filter((c) => c.at < Number(q.get("to")));
  // Newest first; entries of the same millisecond keep the order they were written in (stores list in insertion order).
  items = items.map((c, i) => [c, i]).sort((a, b) => b[0].at - a[0].at || b[1] - a[1]).map(([c]) => c);
  const limit = Math.min(Number(q.get("limit") || 100), 1000), offset = Number(q.get("offset") || 0);
  return { items: items.slice(offset, offset + limit), total: items.length };
}

// ---------- notifications ----------

const siteL = (s) => s?.name ?? {};
const reasonL = (settings, kind, id) => { const r = (settings.reasons[kind] ?? []).find((x) => x.id === id); return r ? { ka: r.ka, en: r.en, ru: r.ru } : id ?? ""; };

/** Queues a notice of this request; it is written with the operation (or by flushNotices). */
export function notify(C, kind, ref, params, aud, link) {
  const n = {
    id: C.ctx.newId(), at: C.ctx.now, kind, params, sev: NOTICE_KINDS[kind]?.sev ?? "info",
    link: link ?? (ref?.id ? `#/ops/${ref.id}` : null), aud: { ...aud, except: C.ctx.user.id },
  };
  C.ctx.out.notices.push(n);
  return n;
}
export async function flushNotices(C) {
  for (const n of C.ctx.out.notices) {
    for (const [k, v] of Object.entries(n.params)) if (typeof v === "function") n.params[k] = v();
    await C.store.put("notices", n);
  }
}

async function listNotices({ store, ctx, perms, inScope }, q) {
  const prefs = (await store.get("prefs", ctx.user.id)) ?? {};
  const read = new Set(prefs.noticeRead ?? []);
  const seen = prefs.noticeSeen ?? 0;
  const isRead = (n) => n.at <= seen || read.has(n.id);
  const mine = (await store.list("notices")).filter((n) => noticeFor(n, { userId: ctx.user.id, perms, inScope })).sort((a, b) => b.at - a.at);
  const limit = Math.min(Number(q.get("limit") || 50), 200);
  return { items: mine.slice(0, limit).map((n) => ({ ...n, read: isRead(n) })), unread: mine.filter((n) => !isRead(n)).length };
}

async function readNotices({ store, ctx }, b) {
  const p = (await store.get("prefs", ctx.user.id)) ?? { id: ctx.user.id };
  if (b.all) { p.noticeSeen = ctx.now; p.noticeRead = []; }
  else p.noticeRead = [...new Set([...(p.noticeRead ?? []), ...(Array.isArray(b.ids) ? b.ids : []).map(String)])].slice(-300);
  await store.put("prefs", p);
  return { ok: true };
}

/**
 * Time-based duties, run once an hour on the server and when the demo opens: maintenance overdue and
 * warranty ending (one notice per site a week), keeping history within its retention.
 * Returns the notices it wrote (the server sends them by e-mail).
 */
export async function sweep(store, ctx) {
  const settings = await settingsOf(store);
  const now = ctx.now;
  const week = Math.floor(now / (7 * DAY));
  const units = await store.list("units");
  const sites = new Map((await store.list("sites")).map((s) => [s.id, s]));
  const notices = await store.list("notices");
  const have = new Set(notices.map((n) => n.key).filter(Boolean));
  const perSite = (pred) => { const m = new Map(); for (const u of units) if (ACTIVE.includes(u.state) && pred(u)) m.set(u.siteId, (m.get(u.siteId) ?? 0) + 1); return m; };
  const out = [];
  const add = (kind, key, params, link, aud) => { if (!have.has(key)) out.push({ id: ctx.newId(), at: now, kind, key, params, link, aud, sev: NOTICE_KINDS[kind].sev }); };
  for (const [siteId, n] of perSite((u) => u.nextServiceAt && u.nextServiceAt < now)) add("service_due", `service_due:${siteId}:${week}`, { n, site: siteL(sites.get(siteId)) }, `#/units?site=${siteId}&due=service`, { perm: "service", site: siteId });
  const lim = now + settings.warrantyWarnDays * DAY;
  for (const [siteId, n] of perSite((u) => u.warrantyUntil && u.warrantyUntil >= now && u.warrantyUntil < lim)) add("warranty_ending", `warranty:${siteId}:${week}`, { n, days: settings.warrantyWarnDays, site: siteL(sites.get(siteId)) }, `#/units?site=${siteId}&due=warranty`, { perm: "assign", site: siteId });
  for (const x of await sweepMore(store, ctx, settings, have)) out.push(x);
  for (const n of out) await store.put("notices", n);
  for (const n of notices) if (n.at < now - 90 * DAY) await store.del("notices", n.id);
  const keep = now - (settings.security?.historyYears ?? 3) * 365 * DAY;
  for (const c of await store.list("changes")) if (c.at < keep) await store.del("changes", c.id);
  return out;
}
/** Requests past their due time; IT records expiring in 30, 7 and 1 days; licenses over their seats. */
async function sweepMore(store, ctx, settings, have) {
  const out = [];
  const now = ctx.now;
  const add = (kind, key, params, link, aud) => { if (!have.has(key)) out.push({ id: ctx.newId(), at: now, kind, key, params, link, aud, sev: NOTICE_KINDS[kind].sev }); };
  const sites = new Map((await store.list("sites")).map((s) => [s.id, s]));
  for (const r of await store.list("requests")) {
    if (!REQUEST_OPEN.includes(r.status) || !r.dueAt || r.dueAt > now) continue;
    const due = new Date(r.dueAt).toISOString().slice(0, 16).replace("T", " ");
    add("request_overdue", `request_overdue:${r.id}`, { no: r.no, title: r.title, due }, `#/requests/${r.id}`, { perm: "request_manage", site: r.siteId });
    if (r.assigneeId) add("request_overdue", `request_overdue:${r.id}:a`, { no: r.no, title: r.title, due }, `#/requests/${r.id}`, { user: r.assigneeId });
  }
  for (const a of await store.list("assets")) {
    const until = a.checked?.until ?? a.until;
    if (until && !a.archived) {
      const days = Math.ceil((until - now) / DAY);
      for (const d of [30, 7, 1]) if (days <= d && days >= 0) {
        add("asset_expiring", `asset:${a.id}:${d}:${until}`, { name: a.name, days, kind: ASSET_L[a.kind], until: new Date(until).toISOString().slice(0, 10) }, `#/it/${a.id}`, { perm: "it" });
        break;
      }
    }
    if (a.kind === "license" && a.seats && (a.assigned?.length ?? 0) > a.seats) add("license_over", `license_over:${a.id}:${a.assigned.length}`, { name: a.name, used: a.assigned.length, seats: a.seats }, `#/it/${a.id}`, { perm: "it" });
  }
  void settings; void sites;
  return out;
}

// ---------- units ----------

function unitText(u, model) {
  return [u.invNo, u.serial, u.note, model?.maker, model?.sku, ...Object.values(model?.name ?? {}), ...Object.values(u.specs ?? {})].join(" ").toLowerCase();
}

async function listUnits({ store }, q) {
  const [units, models, classes] = await Promise.all([store.list("units"), store.list("models"), store.list("classes")]);
  const mById = new Map(models.map((m) => [m.id, m]));
  let items = units;
  // A label or a scanner gives one code: the inventory number or the serial, in any state.
  if (q.get("code")) {
    const c = q.get("code").trim().toLowerCase();
    return { items: items.filter((u) => u.invNo.toLowerCase() === c || (u.serial && u.serial.toLowerCase() === c)), total: 1 };
  }
  if (q.get("ids")) { const ids = new Set(q.get("ids").split(",")); items = items.filter((u) => ids.has(u.id)); }
  const states = q.get("state")?.split(",").filter(Boolean);
  if (states?.length) items = items.filter((u) => states.includes(u.state));
  else if (q.get("all") !== "1") items = items.filter((u) => u.state !== "disposed");
  if (q.get("site")) { const s = q.get("site").split(","); items = items.filter((u) => s.includes(u.siteId)); }
  if (q.get("room")) items = items.filter((u) => u.roomId === q.get("room"));
  if (q.get("holder")) items = items.filter((u) => u.holderId === q.get("holder"));
  if (q.get("model")) items = items.filter((u) => u.modelId === q.get("model"));
  if (q.get("class")) {
    const ix = index(classes);
    const set = subtree(classes, q.get("class"), ix);
    // "ex": pinned subclasses shown as their own tiles are left out of the parent's remainder.
    for (const x of (q.get("ex") ?? "").split(",").filter(Boolean)) for (const id of subtree(classes, x, ix)) set.delete(id);
    items = items.filter((u) => set.has(u.classId));
  }
  if (q.get("due") === "service") { const now = Date.now(); items = items.filter((u) => ACTIVE.includes(u.state) && u.nextServiceAt && u.nextServiceAt < now); }
  if (q.get("due") === "soon") { const lim = Date.now() + (Number(q.get("days")) || 30) * DAY; items = items.filter((u) => ACTIVE.includes(u.state) && u.nextServiceAt && u.nextServiceAt < lim); }
  if (q.get("mounted")) items = items.filter((u) => u.mountedOn === q.get("mounted"));
  if (q.get("due") === "warranty") { const now = Date.now(), lim = now + 30 * DAY; items = items.filter((u) => ACTIVE.includes(u.state) && u.warrantyUntil && u.warrantyUntil >= now && u.warrantyUntil < lim); }
  const text = q.get("q")?.trim().toLowerCase();
  if (text) { const words = text.split(/\s+/); items = items.filter((u) => { const t = unitText(u, mById.get(u.modelId)); return words.every((w) => t.includes(w)); }); }
  const sort = q.get("sort") || "invNo";
  const dir = q.get("dir") === "desc" ? -1 : 1;
  items = [...items].sort((a, b) => {
    const va = sort === "updated" ? a.updatedAt : sort === "cost" ? a.cost?.minor ?? 0 : String(a[sort] ?? "");
    const vb = sort === "updated" ? b.updatedAt : sort === "cost" ? b.cost?.minor ?? 0 : String(b[sort] ?? "");
    return (va > vb ? 1 : va < vb ? -1 : 0) * dir;
  });
  const total = items.length;
  const offset = Number(q.get("offset") || 0), limit = Math.min(Number(q.get("limit") || 200), 5000);
  return { items: items.slice(offset, offset + limit), total };
}

async function getUnit({ store }, id) {
  const u = await store.get("units", id);
  if (!u) throw new Fail(404, "err.notFound");
  const ops = (await store.list("ops")).filter((o) => o.unitIds?.includes(id)).sort((a, b) => b.at - a.at);
  const mounted = (await store.list("units")).filter((x) => x.mountedOn === id);
  return { unit: u, ops, mounted };
}

async function patchUnit(C, id, b) {
  const { store, ctx, need } = C;
  need("assign");
  const u = await store.get("units", id);
  if (!u) throw new Fail(404, "err.notFound");
  const d = { ...u };
  if ("invNo" in b) {
    const inv = clean(b.invNo, 40);
    if (!inv) throw bad("err.invRequired");
    if ((await store.list("units")).some((x) => x.invNo === inv && x.id !== id)) throw bad("err.invTaken", { inv });
    d.invNo = inv;
  }
  for (const k of ["serial", "note", "supplier", "docNo"]) if (k in b) d[k] = clean(b[k], 2000);
  if ("specs" in b) d.specs = Object.fromEntries(Object.entries(b.specs ?? {}).map(([k, v]) => [k, typeof v === "boolean" ? v : clean(v, 200)]).filter(([, v]) => v !== ""));
  if ("cost" in b) d.cost = b.cost?.minor != null ? { minor: Math.round(b.cost.minor), cur: clean(b.cost.cur, 3) } : null;
  for (const k of ["acquiredAt", "warrantyUntil", "nextServiceAt"]) if (k in b) d[k] = dateMs(b[k]);
  if ("photo" in b) d.photo = b.photo || null;
  if ("mountedOn" in b) {
    if (b.mountedOn) {
      const host = await store.get("units", b.mountedOn);
      if (!host || host.id === id || host.siteId !== u.siteId) throw bad("err.mount");
      d.mountedOn = host.id;
    } else d.mountedOn = null;
  }
  if ("modelId" in b && b.modelId !== u.modelId) {
    const m = await store.get("models", b.modelId);
    if (!m) throw bad("err.modelRequired");
    d.modelId = m.id; d.classId = m.classId;
  }
  d.updatedAt = ctx.now;
  await store.put("units", d);
  await logChange(C, "units", u, d);
  return d;
}

// ---------- operations ----------

async function opNo(store, now) {
  const y = new Date(now).getUTCFullYear();
  const n = await nextSeq(store, `op${y}`);
  return `${y}-${String(n).padStart(5, "0")}`;
}

function snap(u, model) {
  return { id: u.id, invNo: u.invNo, serial: u.serial ?? "", model: model?.name ?? {}, modelId: u.modelId, state: u.state, cost: u.cost ?? null };
}

async function loadUnits(C, ids, kind) {
  const { store } = C;
  if (!Array.isArray(ids) || !ids.length) throw bad("err.noUnits");
  const uniq = [...new Set(ids)];
  const out = [];
  for (const id of uniq) {
    const u = await store.get("units", id);
    if (!u) throw bad("err.unitMissing", { id });
    const from = OPS[kind].from;
    if (from && !from.includes(u.state)) throw bad("err.state", { inv: u.invNo, state: u.state, kind });
    C.needSite(u.siteId);
    out.push(u);
  }
  return out;
}

async function models(store) { return new Map((await store.list("models")).map((m) => [m.id, m])); }

/** Photo ids of a request: `photos` and the older single `photo`, without repeats, at most MAX_PHOTOS. */
const photosOf = (b) => [...new Set([...(Array.isArray(b.photos) ? b.photos : []), b.photo].filter((x) => typeof x === "string" && x))].slice(0, MAX_PHOTOS);

/** The protocol of acts: every field made required for this step must be there. */
export function checkProtocol(settings, step, b, extra = {}) {
  const has = {
    photo: () => photosOf(b).length > 0, docNo: () => !!clean(b.docNo), supplier: () => !!clean(b.supplier), cost: () => b.cost?.minor != null,
    serials: () => !!extra.serialsOk, warranty: () => !!b.warrantyUntil, room: () => !!b.roomId, holder: () => !!b.holderId, note: () => !!clean(b.note),
    reason: () => !!b.reason, carrier: () => !!clean(b.carrier), vehicle: () => !!clean(b.vehicle), expectedAt: () => !!b.expectedAt, vendor: () => !!clean(b.vendor),
    unit: () => !!b.unitId,
  };
  for (const f of settings.protocol?.[step] ?? []) if (has[f] && !has[f]()) throw bad("err.protocol", { field: f, step });
}

async function createOp(C, b) {
  const { store, ctx, settings, need } = C;
  const kind = b.kind;
  if (!OPS[kind]) throw bad("err.kind");
  need(OPS[kind].perm);
  const reasons = settings.reasons[kind] ?? [];
  if (b.reason && reasons.length && !reasons.some((r) => r.id === b.reason)) throw bad("err.reason");
  if (kind === "receive") {
    const n = (Array.isArray(b.serials) ? b.serials : String(b.serials ?? "").split(/[\n,;]+/)).map((x) => clean(x, 80)).filter(Boolean).length;
    checkProtocol(settings, kind, b, { serialsOk: n >= Math.round(num(b.qty) ?? 1) });
  } else if (!["audit", "assemble", "disassemble"].includes(kind)) checkProtocol(settings, kind, b);
  const op = {
    id: ctx.newId(), no: null, kind, status: "done", at: dateMs(b.at) ?? ctx.now, createdAt: ctx.now,
    by: { id: ctx.user.id, name: ctx.user.name }, unitIds: [], reason: b.reason || null, note: clean(b.note, 2000),
    photos: photosOf(b), docNo: clean(b.docNo, 60),
  };
  op.photo = op.photos[0] ?? null;
  const mm = await models(store);
  const put = (u) => store.put("units", { ...u, updatedAt: ctx.now });

  if (kind === "receive") {
    const site = await store.get("sites", b.siteId);
    if (!site) throw bad("err.siteRequired");
    C.needSite(site.id);
    const model = mm.get(b.modelId);
    if (!model) throw bad("err.modelRequired");
    const qty = Math.round(num(b.qty) ?? 1);
    if (qty < 1 || qty > 500) throw bad("err.qty");
    const serials = (Array.isArray(b.serials) ? b.serials : String(b.serials ?? "").split(/[\n,;]+/)).map((s) => clean(s, 80)).filter(Boolean);
    if (serials.length > qty) throw bad("err.serialsQty");
    const state = ["in_stock", "in_service"].includes(b.state) ? b.state : settings.receiveState;
    const cls = await store.get("classes", model.classId);
    const existing = new Set((await store.list("units")).map((u) => u.invNo));
    const manual = (Array.isArray(b.invNos) ? b.invNos : []).map((s) => clean(s, 40));
    const cost = b.cost?.minor != null ? { minor: Math.round(b.cost.minor), cur: clean(b.cost.cur, 3) || settings.currency } : model.price ?? null;
    const sdays = serviceDaysOf(await store.list("classes"), model, settings.serviceDays);
    Object.assign(op, { siteId: site.id, toSiteId: site.id, modelId: model.id, supplier: clean(b.supplier, 120), cost });
    for (let i = 0; i < qty; i++) {
      let inv = manual[i];
      if (inv) { if (existing.has(inv)) throw bad("err.invTaken", { inv }); }
      else do inv = fillPattern(settings.invPattern, { seq: await nextSeq(store, "inv"), site, cls, now: ctx.now }); while (existing.has(inv));
      existing.add(inv);
      const u = {
        id: ctx.newId(), invNo: inv, modelId: model.id, classId: model.classId, serial: serials[i] ?? "", state, prevState: null,
        siteId: site.id, roomId: b.roomId || null, holderId: b.holderId || null, specs: b.specs ?? {}, cost,
        acquiredAt: dateMs(b.acquiredAt) ?? op.at, warrantyUntil: dateMs(b.warrantyUntil), supplier: op.supplier, docNo: op.docNo,
        lastServiceAt: null, nextServiceAt: sdays ? op.at + sdays * DAY : null, photo: b.unitPhoto || null, note: "", pos: null, createdAt: ctx.now,
      };
      await put(u);
      op.unitIds.push(u.id);
    }
    op.state = state;
  } else if (kind === "assemble" || kind === "disassemble") {
    const host = await store.get("units", b.hostId);
    if (!host) throw bad("err.unitMissing", { id: b.hostId });
    C.needSite(host.siteId);
    const all = await store.list("units");
    let parts;
    if (kind === "assemble") {
      parts = [];
      for (const pid of [...new Set(b.componentIds ?? [])]) {
        const p = all.find((x) => x.id === pid);
        if (!p || p.id === host.id || p.siteId !== host.siteId || p.mountedOn || !["in_stock", "in_service"].includes(p.state)) throw bad("err.kitPart", { inv: p?.invNo ?? pid });
        parts.push(p);
      }
      if (!parts.length) throw bad("err.noUnits");
      for (const p of parts) await put({ ...p, mountedOn: host.id, state: host.state === "in_service" ? "in_service" : p.state, roomId: host.roomId ?? p.roomId, holderId: host.holderId ?? p.holderId, pos: null });
    } else {
      parts = all.filter((x) => x.mountedOn === host.id);
      if (!parts.length) throw bad("err.kitEmpty");
      for (const p of parts) await put({ ...p, mountedOn: null, state: p.state === "in_service" ? "in_stock" : p.state, pos: null });
    }
    Object.assign(op, { siteId: host.siteId, hostId: host.id, unitIds: [host.id, ...parts.map((p) => p.id)] });
    op.units = [host, ...parts].map((u) => snap(u, mm.get(u.modelId)));
  } else if (kind === "audit") {
    const site = await store.get("sites", b.siteId);
    if (!site) throw bad("err.siteRequired");
    C.needSite(site.id);
    const expected = (await store.list("units")).filter((u) => u.siteId === site.id && (ACTIVE.includes(u.state) || u.state === "missing")).map((u) => u.id);
    Object.assign(op, { siteId: site.id, status: "open", unitIds: expected, found: [], extra: [] });
  } else {
    const units = await loadUnits(C, b.unitIds, kind);
    op.unitIds = units.map((u) => u.id);
    op.siteId = units[0].siteId;
    if (kind === "transfer") {
      const to = await store.get("sites", b.toSiteId);
      if (!to) throw bad("err.siteRequired");
      if (units.some((u) => u.siteId !== op.siteId)) throw bad("err.oneSite");
      if (to.id === op.siteId) throw bad("err.sameSite");
      Object.assign(op, { toSiteId: to.id, carrier: clean(b.carrier, 120), vehicle: clean(b.vehicle, 40), expectedAt: dateMs(b.expectedAt) });
      if (settings.transferNeedsAccept) {
        op.status = "in_transit";
        await notify(C, "transfer_incoming", op, { no: () => op.no, n: units.length, from: siteL(await store.get("sites", op.siteId)), to: siteL(to) }, { perm: "accept", site: to.id });
        for (const u of units) await put({ ...u, prevState: u.state, state: "in_transit", opId: op.id, holderId: null, roomId: null, pos: null, mountedOn: null });
      } else {
        for (const u of units) await put({ ...u, siteId: to.id, holderId: null, roomId: null, pos: null, mountedOn: null });
      }
    } else if (kind === "assign") {
      if ("holderId" in b && b.holderId && !(await store.get("employees", b.holderId))) throw bad("err.notFound");
      if (b.roomId) { const r = await store.get("rooms", b.roomId); if (!r || r.siteId !== op.siteId) throw bad("err.room"); }
      Object.assign(op, { holderId: b.holderId ?? undefined, roomId: b.roomId ?? undefined });
      for (const u of units) {
        const d = { ...u };
        if ("holderId" in b) d.holderId = b.holderId || null;
        if ("roomId" in b && b.roomId !== u.roomId) { d.roomId = b.roomId || null; d.pos = null; }
        await put(d);
      }
    } else if (kind === "commission") {
      // Put into use at a place: the room (the protocol may require it, with a photo of the placement).
      if (b.roomId) { const r = await store.get("rooms", b.roomId); if (!r || units.some((u) => u.siteId !== r.siteId)) throw bad("err.room"); op.roomId = r.id; }
      for (const u of units) await put({ ...u, prevState: u.state, state: "in_service", ...(op.roomId && op.roomId !== u.roomId ? { roomId: op.roomId, pos: null } : {}) });
    } else if (kind === "reserve") {
      for (const u of units) await put({ ...u, prevState: u.state, state: "in_stock" });
    } else if (kind === "repair") {
      Object.assign(op, { vendor: clean(b.vendor, 120), contractorId: b.contractorId || null, requestId: b.requestId || null, expectedAt: dateMs(b.expectedAt) });
      for (const u of units) await put({ ...u, prevState: u.state, state: "under_repair" });
    } else if (kind === "repair_done") {
      const state = b.state === "in_stock" ? "in_stock" : "in_service";
      Object.assign(op, { contractorId: b.contractorId || null, vendor: clean(b.vendor, 120), cost: b.cost?.minor != null ? { minor: Math.round(b.cost.minor), cur: clean(b.cost.cur, 3) || settings.currency } : null, state });
      for (const u of units) await put({ ...u, prevState: u.state, state });
    } else if (kind === "service") {
      const classes = await store.list("classes");
      Object.assign(op, { vendor: clean(b.vendor, 120), contractorId: b.contractorId || null, cost: b.cost?.minor != null ? { minor: Math.round(b.cost.minor), cur: clean(b.cost.cur, 3) || settings.currency } : null });
      // Parts used and a meter reading (hours, cycles, km) when the model counts one.
      op.parts = (Array.isArray(b.parts) ? b.parts : []).slice(0, 50).map((p) => ({ name: clean(p.name, 120), qty: num(p.qty) ?? 1, cost: p.cost?.minor != null ? { minor: Math.round(p.cost.minor), cur: clean(p.cost.cur, 3) || settings.currency } : null })).filter((p) => p.name);
      if (num(b.meter) != null) op.meter = num(b.meter);
      if (b.nextAt) op.nextAt = dateMs(b.nextAt);
      for (const u of units) {
        const days = serviceDaysOf(classes, mm.get(u.modelId), settings.serviceDays);
        await put({ ...u, lastServiceAt: op.at, nextServiceAt: op.nextAt ?? (days ? op.at + days * DAY : null), ...(op.meter != null && units.length === 1 ? { meter: op.meter, meterAt: op.at, serviceMeter: op.meter } : {}) });
      }
    } else if (kind === "dispose") {
      if (!b.reason) throw bad("err.reasonRequired");
      if (settings.disposeNeedsApproval) {
        op.status = "pending";
        await notify(C, "dispose_pending", op, { no: () => op.no, n: units.length, reason: reasonL(settings, "dispose", b.reason) }, { perm: "dispose_approve" });
        for (const u of units) await put({ ...u, prevState: u.state, state: "pending_disposal", opId: op.id });
      } else {
        for (const u of units) await put({ ...u, prevState: u.state, state: "disposed", disposedAt: ctx.now, holderId: null, pos: null, mountedOn: null });
      }
    }
    op.units = units.map((u) => snap(u, mm.get(u.modelId)));
  }
  if (kind === "receive") op.units = (await Promise.all(op.unitIds.map((id) => store.get("units", id)))).map((u) => snap(u, mm.get(u.modelId)));
  op.no = await opNo(store, ctx.now);
  for (const n of ctx.out.notices) for (const [k, v] of Object.entries(n.params)) if (typeof v === "function") n.params[k] = v();
  for (const n of ctx.out.notices) await store.put("notices", n);
  await store.put("ops", op);
  ctx.out.events.push({ event: "op.created", data: { id: op.id, no: op.no, kind: op.kind, status: op.status } });
  return op;
}

async function opAction(C, id, action, b) {
  const { store, ctx, settings, need, perms } = C;
  const op = await store.get("ops", id);
  if (!op) throw new Fail(404, "err.notFound");
  const at = ctx.now;
  const who = { id: ctx.user.id, name: ctx.user.name };
  const unitsOf = async () => (await Promise.all(op.unitIds.map((x) => store.get("units", x)))).filter(Boolean);
  const put = (u) => store.put("units", { ...u, updatedAt: at });

  if (op.kind === "transfer" && action === "accept") {
    need("accept");
    if (op.status !== "in_transit") throw bad("err.opClosed");
    C.needSite(op.toSiteId);
    checkProtocol(settings, "accept", b);
    const missing = new Set(Array.isArray(b.missing) ? b.missing : []);
    const state = b.state === "in_stock" ? "in_stock" : b.state === "in_service" ? "in_service" : settings.acceptState;
    const lines = [];
    for (const u of await unitsOf()) {
      if (u.state !== "in_transit" || u.opId !== op.id) continue;
      if (missing.has(u.id)) { await put({ ...u, state: "missing", opId: null }); lines.push({ id: u.id, ok: false }); }
      else { await put({ ...u, siteId: op.toSiteId, state, opId: null, prevState: "in_transit" }); lines.push({ id: u.id, ok: true }); }
    }
    Object.assign(op, { status: missing.size ? "partial" : "done", accepted: { by: who, at, note: clean(b.note, 1000), state, lines, photos: photosOf(b) } });
    if (missing.size) await notify(C, "transfer_missing", op, { no: op.no, n: missing.size }, { perm: "transfer", site: op.siteId });
  } else if (op.kind === "transfer" && action === "cancel") {
    need("transfer");
    if (op.status !== "in_transit") throw bad("err.opClosed");
    C.needSite(op.siteId);
    for (const u of await unitsOf()) if (u.opId === op.id) await put({ ...u, state: u.prevState || "in_stock", opId: null });
    Object.assign(op, { status: "cancelled", cancelled: { by: who, at, note: clean(b.note, 1000) } });
  } else if (op.kind === "dispose" && (action === "approve" || action === "reject")) {
    need("dispose_approve");
    if (op.status !== "pending") throw bad("err.opClosed");
    if (settings.disposeFourEyes && op.by.id === ctx.user.id && ctx.user.kind !== "admin") throw bad("err.fourEyes");
    checkProtocol(settings, "approve", b);
    for (const u of await unitsOf()) {
      if (u.opId !== op.id) continue;
      if (action === "approve") await put({ ...u, state: "disposed", disposedAt: at, opId: null, holderId: null, pos: null, mountedOn: null });
      else await put({ ...u, state: u.prevState || "in_stock", opId: null });
    }
    Object.assign(op, { status: action === "approve" ? "done" : "rejected", decision: { by: who, at, note: clean(b.note, 1000) } });
    await notify(C, "dispose_decided", op, { no: op.no, by: who.name, decision: { en: action === "approve" ? "approved" : "rejected", ru: action === "approve" ? "одобрена" : "отклонена", ka: action === "approve" ? "დამტკიცდა" : "უარყოფილია" } }, { user: op.by.id });
  } else if (op.kind === "audit" && action === "mark") {
    need("audit");
    if (op.status !== "open") throw bad("err.opClosed");
    const found = new Set(op.found ?? []);
    for (const x of b.found ?? []) if (op.unitIds.includes(x)) found.add(x);
    for (const x of b.unfound ?? []) found.delete(x);
    let hit = null;
    if (b.code) {
      const code = clean(b.code, 80).toLowerCase();
      const all = await store.list("units");
      const u = all.find((x) => x.invNo.toLowerCase() === code) ?? all.find((x) => x.serial && x.serial.toLowerCase() === code);
      if (!u) throw bad("err.codeUnknown", { code: b.code });
      if (op.unitIds.includes(u.id)) found.add(u.id);
      else if (!(op.extra ?? []).includes(u.id)) op.extra = [...(op.extra ?? []), u.id];
      hit = u.id;
    }
    op.found = [...found];
    await store.put("ops", op);
    return { ...op, hit };
  } else if (op.kind === "audit" && action === "finish") {
    need("audit");
    if (op.status !== "open") throw bad("err.opClosed");
    checkProtocol(settings, "audit", b);
    const found = new Set(op.found ?? []);
    const mm = await models(store);
    const missing = [], recovered = [];
    for (const u of await unitsOf()) {
      if (found.has(u.id)) {
        if (u.state === "missing") { await put({ ...u, state: "in_stock", prevState: "missing", lastSeenAt: at }); recovered.push(u.id); }
        else await put({ ...u, lastSeenAt: at });
      } else if (ACTIVE.includes(u.state)) { await put({ ...u, prevState: u.state, state: "missing" }); missing.push(u.id); }
    }
    op.units = (await unitsOf()).map((u) => snap(u, mm.get(u.modelId)));
    Object.assign(op, { status: "done", finished: { by: who, at, missing, recovered, note: clean(b.note, 1000), photos: photosOf(b) } });
    if (missing.length) await notify(C, "audit_missing", op, { no: op.no, n: missing.length, site: siteL(await store.get("sites", op.siteId)) }, { perm: "audit", site: op.siteId });
  } else if (op.kind === "audit" && action === "cancel") {
    need("audit");
    if (op.status !== "open") throw bad("err.opClosed");
    Object.assign(op, { status: "cancelled", cancelled: { by: who, at } });
  } else throw bad("err.action");
  void perms;
  for (const n of ctx.out.notices) await store.put("notices", n);
  await store.put("ops", op);
  ctx.out.events.push({ event: "op.updated", data: { id: op.id, no: op.no, kind: op.kind, status: op.status, action } });
  return op;
}

async function listOps({ store, ctx }, q) {
  let items = await store.list("ops");
  if (q.get("kind")) { const k = q.get("kind").split(","); items = items.filter((o) => k.includes(o.kind)); }
  if (q.get("status")) { const s = q.get("status").split(","); items = items.filter((o) => s.includes(o.status)); }
  if (q.get("site")) items = items.filter((o) => o.siteId === q.get("site") || o.toSiteId === q.get("site"));
  if (q.get("unit")) items = items.filter((o) => o.unitIds?.includes(q.get("unit")));
  if (q.get("mine") === "1") items = items.filter((o) => o.by?.id === ctx.user.id);
  if (q.get("from")) items = items.filter((o) => o.at >= Number(q.get("from")));
  if (q.get("to")) items = items.filter((o) => o.at < Number(q.get("to")));
  items.sort((a, b) => b.at - a.at || String(b.no).localeCompare(String(a.no)));
  const total = items.length;
  const limit = Math.min(Number(q.get("limit") || 100), 2000), offset = Number(q.get("offset") || 0);
  return { items: items.slice(offset, offset + limit).map(({ units, ...o }) => ({ ...o, count: o.unitIds?.length ?? 0, first: units?.[0] ?? null })), total };
}

async function getOp({ store }, id) {
  const op = await store.get("ops", id);
  if (!op) throw new Fail(404, "err.notFound");
  if (op.kind === "audit" && op.status === "open") {
    const mm = await models(store);
    const ids = [...op.unitIds, ...(op.extra ?? [])];
    op.units = (await Promise.all(ids.map((x) => store.get("units", x)))).filter(Boolean).map((u) => snap(u, mm.get(u.modelId)));
  }
  return op;
}

// ---------- dashboard ----------

async function dashboard({ store, ctx, settings, inScope }) {
  const [units, ops] = await Promise.all([store.list("units"), store.list("ops")]);
  const now = ctx.now;
  const byState = Object.fromEntries(STATES.map((s) => [s, 0]));
  const byClass = {}, bySite = {}, value = {};
  let serviceDue = 0, warranty = 0;
  for (const u of units) {
    byState[u.state] = (byState[u.state] ?? 0) + 1;
    if (u.state === "disposed") continue;
    const c = (byClass[u.classId] ??= { total: 0 });
    c.total++; c[u.state] = (c[u.state] ?? 0) + 1;
    const s = (bySite[u.siteId] ??= { total: 0 });
    s.total++; s[u.state] = (s[u.state] ?? 0) + 1;
    if (u.cost?.minor) value[u.cost.cur] = (value[u.cost.cur] ?? 0) + u.cost.minor;
    if (ACTIVE.includes(u.state) && u.nextServiceAt && u.nextServiceAt < now) serviceDue++;
    if (ACTIVE.includes(u.state) && u.warrantyUntil && u.warrantyUntil >= now && u.warrantyUntil < now + settings.warrantyWarnDays * DAY) warranty++;
  }
  const strip = ({ units: _u, ...o }) => ({ ...o, count: o.unitIds?.length ?? 0, first: _u?.[0] ?? null });
  const incoming = ops.filter((o) => o.kind === "transfer" && o.status === "in_transit" && inScope(o.toSiteId)).sort((a, b) => a.at - b.at).map(strip);
  const approvals = ops.filter((o) => o.kind === "dispose" && o.status === "pending").sort((a, b) => a.at - b.at).map(strip);
  const audits = ops.filter((o) => o.kind === "audit" && o.status === "open").map(strip);
  const recent = [...ops].sort((a, b) => b.at - a.at).slice(0, 12).map(strip);
  const month = ops.filter((o) => o.at > now - 30 * DAY);
  const flow = { received: 0, disposed: 0, transferred: 0 };
  for (const o of month) {
    if (o.kind === "receive") flow.received += o.unitIds.length;
    if (o.kind === "dispose" && o.status === "done") flow.disposed += o.unitIds.length;
    if (o.kind === "transfer") flow.transferred += o.unitIds.length;
  }
  const reqs = (await store.list("requests")).filter((r) => REQUEST_OPEN.includes(r.status) && inScope(r.siteId));
  const requestsOpen = { open: reqs.length, fresh: reqs.filter((r) => r.status === "new").length, overdue: reqs.filter((r) => r.dueAt && r.dueAt < now).length };
  return { byState, byClass, bySite, value, serviceDue, warranty, incoming, approvals, audits, recent, flow, requests: requestsOpen, total: units.length - byState.disposed };
}

// ---------- export / import (the reference database) ----------

export const COLLECTIONS = ["settings", "classes", "models", "sites", "rooms", "employees", "units", "ops", "counters", "members", "prefs", "changes"];

async function exportAll(store) {
  const out = { format: "iams", version: 1 };
  for (const c of COLLECTIONS) out[c] = await store.list(c);
  return out;
}

async function importAll(store, data) {
  if (data?.format !== "iams") throw bad("err.importFormat");
  for (const c of COLLECTIONS) {
    if (c === "members" || c === "prefs") continue; // accounts stay as they are
    for (const d of await store.list(c)) await store.del(c, d.id);
    for (const d of data[c] ?? []) if (d?.id) await store.put(c, d);
  }
  return { ok: true };
}

/** Text of a unit for lists outside the core (pages use it for search highlights). */
export const unitLabel = (u, model, lang) => `${u.invNo} · ${L(model?.name, lang)}`;

// ---------- import of equipment from a spreadsheet ----------
// rows: [{ invNo, model, maker, class, site, room, serial, cost, currency, acquiredAt, warrantyUntil, state,
//          holder, note, specs }]; options: { createModels, createSites, createClasses }; dryRun: check only.
// Every row is checked first; nothing is written while any row has an error. Units of one site come in as one
// "receive" operation with the reason "initial registration".

const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const names = (v) => (v && typeof v === "object" ? Object.values(v) : [v]).map(norm).filter(Boolean);
const STATE_WORDS = {
  in_stock: ["in_stock", "stock", "in stock", "warehouse", "склад", "на складе", "резерв", "საწყობში", "საწყობი"],
  in_service: ["in_service", "service", "in use", "in service", "used", "работа", "в работе", "эксплуатация", "в эксплуатации", "ექსპლუატაციაში", "მუშაობს"],
};
function parseDate(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v > 20000 && v < 80000 ? Date.UTC(1899, 11, 30) + v * DAY : v > 1e11 ? v : null; // Excel serial days
  const s = String(v).trim();
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : undefined;
}
function parseMoney(v) {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(/[^\d.,-]/g, "").replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : undefined;
}

async function importUnits(C, b) {
  const { store, ctx, settings, perms } = C;
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 20000) : [];
  if (!rows.length) throw bad("err.importEmpty");
  const o = b.options ?? {};
  if ((o.createModels || o.createClasses) && !perms.has("catalog")) throw new Fail(403, "err.forbidden", { perm: "catalog" });
  if (o.createSites && !perms.has("sites")) throw new Fail(403, "err.forbidden", { perm: "sites" });
  const classes = await store.list("classes"), mdls = await store.list("models"), sites = await store.list("sites");
  const rooms = await store.list("rooms"), employees = await store.list("employees");
  const taken = new Set((await store.list("units")).map((u) => u.invNo.toLowerCase()));
  const ix = index(classes);
  const pathName = (c) => { const out = []; let x = c; while (x) { out.unshift(names(x.name)); x = ix.byId.get(x.parent); } return out; };
  // New things are planned once and shared by the rows that need them.
  const plan = { classes: new Map(), models: new Map(), sites: new Map() };

  const findClass = (v) => {
    const parts = String(v ?? "").split(/\s*(?:›|>|\/|\\)\s*/).map(norm).filter(Boolean);
    if (!parts.length) return null;
    // A level matches by a whole name in any language, or else by a part of one ("Furniture" → "Furniture and fittings").
    const fits = (exact) => (c) => { const p = pathName(c); return p.length >= parts.length && parts.every((x, i) => p[p.length - parts.length + i].some((n) => (exact ? n === x : n.includes(x)))); };
    const hit = classes.find(fits(true)) ?? classes.find(fits(false));
    if (hit) return hit.id;
    const key = parts.join("/");
    if (plan.classes.has(key)) return plan.classes.get(key).id;
    if (!o.createClasses) return undefined;
    // Missing levels are made under the deepest existing one.
    let parent = null, made = null;
    for (let i = 0; i < parts.length; i++) {
      const sub = parts.slice(0, i + 1).join("/");
      const ex = classes.find((c) => { const p = pathName(c); return p.length === i + 1 && parts.slice(0, i + 1).every((x, k) => p[k].includes(x)); })
        ?? classes.find((c) => { const p = pathName(c); return p.length === i + 1 && parts.slice(0, i + 1).every((x, k) => p[k].some((n) => n.includes(x))); });
      if (ex) { parent = ex.id; continue; }
      if (plan.classes.has(sub)) { parent = plan.classes.get(sub).id; continue; }
      made = { id: ctx.newId(), parent, name: { ka: String(v).split(/\s*(?:›|>|\/|\\)\s*/)[i] }, fields: [], sort: 999, pinned: false, createdAt: ctx.now, updatedAt: ctx.now };
      plan.classes.set(sub, made);
      parent = made.id;
    }
    return parent;
  };
  const findModel = (r, classId) => {
    const nm = norm(r.model), mk = norm(r.maker);
    if (!nm) return null;
    const ok = (m) => names(m.name).includes(nm) && (!mk || norm(m.maker) === mk) && (!classId || m.classId === classId);
    const hit = mdls.find(ok) ?? mdls.find((m) => names(m.name).includes(nm) && (!classId || m.classId === classId));
    if (hit) return hit;
    const key = `${classId}|${nm}|${mk}`;
    if (plan.models.has(key)) return plan.models.get(key);
    if (!o.createModels || !classId) return undefined;
    const m = { id: ctx.newId(), classId, name: { ka: String(r.model).trim() }, maker: String(r.maker ?? "").trim(), specs: {}, createdAt: ctx.now, updatedAt: ctx.now };
    plan.models.set(key, m);
    return m;
  };
  const findSite = (v) => {
    const n = norm(v);
    if (!n) return null;
    const hit = sites.find((s) => norm(s.code) === n) ?? sites.find((s) => names(s.name).includes(n));
    if (hit) return hit;
    if (plan.sites.has(n)) return plan.sites.get(n);
    if (!o.createSites) return undefined;
    const code = /^[a-z0-9_-]{2,10}$/i.test(String(v).trim()) ? String(v).trim().toUpperCase() : "";
    const s = { id: ctx.newId(), kind: "store", name: { ka: String(v).trim() }, code, archived: false, createdAt: ctx.now, updatedAt: ctx.now };
    plan.sites.set(n, s);
    return s;
  };

  const seen = new Set();
  const report = rows.map((r, i) => {
    const errors = [], warnings = [];
    const classId = r.class ? findClass(r.class) : null;
    if (classId === undefined) errors.push(["err.imp.class", { v: r.class }]);
    const m = findModel(r, classId || null);
    if (m === null) errors.push(["err.imp.noModel", {}]);
    else if (m === undefined) errors.push([classId ? "err.imp.model" : "err.imp.modelNoClass", { v: r.model }]);
    const site = findSite(r.site);
    if (site === null) errors.push(["err.imp.noSite", {}]);
    else if (site === undefined) errors.push(["err.imp.site", { v: r.site }]);
    else if (!C.inScope(site.id) && sites.includes(site)) errors.push(["err.siteScope", {}]);
    const inv = String(r.invNo ?? "").trim();
    if (inv) {
      if (taken.has(inv.toLowerCase()) || seen.has(inv.toLowerCase())) errors.push(["err.invTaken", { inv }]);
      seen.add(inv.toLowerCase());
    }
    const cost = parseMoney(r.cost);
    if (cost === undefined) errors.push(["err.imp.cost", { v: r.cost }]);
    const acquiredAt = parseDate(r.acquiredAt), warrantyUntil = parseDate(r.warrantyUntil);
    if (acquiredAt === undefined) errors.push(["err.imp.date", { v: r.acquiredAt }]);
    if (warrantyUntil === undefined) errors.push(["err.imp.date", { v: r.warrantyUntil }]);
    let state = settings.receiveState;
    if (r.state) {
      const w = norm(r.state);
      const st = Object.entries(STATE_WORDS).find(([, list]) => list.includes(w))?.[0];
      if (st) state = st; else warnings.push(["err.imp.state", { v: r.state }]);
    }
    let roomId = null, holderId = null;
    if (r.room && site && site !== null) {
      const room = rooms.find((x) => x.siteId === site.id && names(x.name).includes(norm(r.room)));
      if (room) roomId = room.id; else warnings.push(["err.imp.room", { v: r.room }]);
    }
    if (r.holder) {
      const e = employees.find((x) => norm(x.name) === norm(r.holder) || (x.personalNo && norm(x.personalNo) === norm(r.holder)));
      if (e) holderId = e.id; else warnings.push(["err.imp.holder", { v: r.holder }]);
    }
    return { row: i + 1, errors, warnings, u: { inv, model: m, site, roomId, holderId, state, serial: String(r.serial ?? "").trim().slice(0, 80), cost: cost != null ? { minor: cost, cur: String(r.currency || settings.currency).toUpperCase().slice(0, 3) } : (m?.price ?? null), acquiredAt, warrantyUntil, note: clean(r.note, 2000), specs: r.specs && typeof r.specs === "object" ? r.specs : {} } };
  });
  const bad = report.filter((x) => x.errors.length).length;
  const summary = {
    total: rows.length, ok: rows.length - bad, errors: bad, warnings: report.filter((x) => x.warnings.length).length,
    create: { classes: plan.classes.size, models: plan.models.size, sites: plan.sites.size },
    rows: report.filter((x) => x.errors.length || x.warnings.length).slice(0, 500).map(({ row, errors, warnings }) => ({ row, errors, warnings })),
  };
  if (b.dryRun || bad) return { ...summary, done: false };

  for (const c of plan.classes.values()) await store.put("classes", c);
  for (const m of plan.models.values()) await store.put("models", m);
  for (const s of plan.sites.values()) await store.put("sites", s);
  const allClasses = await store.list("classes");
  const bySite = new Map();
  for (const x of report) { if (!bySite.has(x.u.site.id)) bySite.set(x.u.site.id, []); bySite.get(x.u.site.id).push(x.u); }
  const ops = [];
  for (const [siteId, list] of bySite) {
    const site = await store.get("sites", siteId);
    const op = { id: ctx.newId(), no: null, kind: "receive", status: "done", at: ctx.now, createdAt: ctx.now, by: { id: ctx.user.id, name: ctx.user.name }, unitIds: [], reason: "initial", note: clean(b.note, 2000), photos: [], photo: null, docNo: clean(b.docNo, 60), siteId, toSiteId: siteId, imported: true };
    for (const x of list) {
      let inv = x.inv;
      if (!inv) do inv = fillPattern(settings.invPattern, { seq: await nextSeq(store, "inv"), site, cls: allClasses.find((c) => c.id === x.model.classId), now: ctx.now }); while (taken.has(inv.toLowerCase()));
      taken.add(inv.toLowerCase());
      const sdays = serviceDaysOf(allClasses, x.model, settings.serviceDays);
      const at = x.acquiredAt ?? ctx.now;
      const u = {
        id: ctx.newId(), invNo: inv, modelId: x.model.id, classId: x.model.classId, serial: x.serial, state: x.state, prevState: null,
        siteId, roomId: x.roomId, holderId: x.holderId, specs: x.specs, cost: x.cost, acquiredAt: at, warrantyUntil: x.warrantyUntil,
        supplier: "", docNo: op.docNo, lastServiceAt: null, nextServiceAt: sdays ? Math.max(at, ctx.now - 30 * DAY) + sdays * DAY : null,
        photo: null, note: x.note, pos: null, createdAt: ctx.now, updatedAt: ctx.now,
      };
      await store.put("units", u);
      op.unitIds.push(u.id);
    }
    const mm = await models(store);
    op.units = (await Promise.all(op.unitIds.map((id) => store.get("units", id)))).map((u) => snap(u, mm.get(u.modelId)));
    op.no = await opNo(store, ctx.now);
    await store.put("ops", op);
    ops.push({ id: op.id, no: op.no, siteId, count: op.unitIds.length });
  }
  ctx.out.events.push({ event: "units.imported", data: { count: rows.length, ops: ops.map((x) => x.id) } });
  return { ...summary, done: true, ops };
}

// ---------- reports ----------
// Flat rows for tables and spreadsheets; the page computes totals and book values (shared/accounting.js).

async function report(C, name, q) {
  const { store, inScope, ctx } = C;
  const from = Number(q.get("from") || 0), to = Number(q.get("to") || Date.now() + DAY);
  const site = q.get("site");
  if (name === "movements") {
    // Every unit line of receiving, shipment, acceptance, disposal and audit results in the period.
    const ops = (await store.list("ops")).filter((o) => o.at >= from && o.at < to && ["receive", "transfer", "dispose", "audit"].includes(o.kind));
    const rows = [];
    for (const o of ops.sort((a, b) => a.at - b.at)) {
      if (o.kind === "audit" && o.status !== "done") continue;
      if (site && o.siteId !== site && o.toSiteId !== site) continue;
      if (!inScope(o.siteId) && !inScope(o.toSiteId)) continue;
      const lines = new Map((o.accepted?.lines ?? []).map((l) => [l.id, l.ok]));
      for (const u of o.units ?? []) {
        if (o.kind === "audit" && !o.finished?.missing?.includes(u.id) && !o.finished?.recovered?.includes(u.id)) continue;
        rows.push({
          at: o.at, opId: o.id, no: o.no, kind: o.kind, status: o.status, reason: o.reason ?? null, docNo: o.docNo ?? "",
          unitId: u.id, invNo: u.invNo, model: u.model, serial: u.serial, cost: u.cost,
          fromSiteId: o.kind === "receive" ? null : o.siteId, toSiteId: o.kind === "transfer" ? o.toSiteId : o.kind === "receive" ? o.siteId : null,
          result: o.kind === "transfer" ? (lines.get(u.id) === false ? "missing" : o.accepted ? "accepted" : o.status) : o.kind === "audit" ? (o.finished.missing.includes(u.id) ? "missing" : "recovered") : o.status,
          by: o.by?.name ?? "",
        });
      }
    }
    return { rows };
  }
  if (name === "costs") {
    // Per unit: what repairs and maintenance cost in the period (an operation's cost is shared by its units)
    // and how many days it spent under repair.
    const per = new Map();
    const at = (id) => { if (!per.has(id)) per.set(id, { unitId: id, repairs: 0, services: 0, repairCost: {}, serviceCost: {}, partsCost: {}, downDays: 0 }); return per.get(id); };
    const add = (bag, m, n) => { if (m?.minor) bag[m.cur] = (bag[m.cur] ?? 0) + Math.round(m.minor / n); };
    const ops = (await store.list("ops")).filter((o) => o.at < to).sort((a, b) => a.at - b.at);
    const openRepair = new Map();
    for (const o of ops) {
      const n = o.unitIds?.length || 1;
      if (o.kind === "repair") for (const id of o.unitIds) openRepair.set(id, o.at);
      if (o.kind === "repair_done") for (const id of o.unitIds) {
        const start = openRepair.get(id);
        openRepair.delete(id);
        if (o.at < from) continue;
        const x = at(id);
        x.repairs++;
        add(x.repairCost, o.cost, n);
        if (start) x.downDays += Math.max(0, (o.at - Math.max(start, from)) / DAY);
      }
      if (o.kind === "service" && o.at >= from) for (const id of o.unitIds) {
        const x = at(id);
        x.services++;
        add(x.serviceCost, o.cost, n);
        for (const p of o.parts ?? []) add(x.partsCost, p.cost ? { minor: p.cost.minor * (p.qty || 1), cur: p.cost.cur } : null, n);
      }
    }
    // Still under repair at the end of the period.
    for (const [id, start] of openRepair) at(id).downDays += Math.max(0, (Math.min(to, ctx.now) - Math.max(start, from)) / DAY);
    for (const x of per.values()) x.downDays = Math.round(x.downDays * 10) / 10;
    return { rows: [...per.values()] };
  }
  throw new Fail(404, "err.notFound");
}

// ---------- contractors ----------

async function contractorDoc({ ctx }, b, old) {
  const d = old ? { ...old } : { id: ctx.newId(), kind: "service", active: true, createdAt: ctx.now };
  if ("name" in b) d.name = clean(b.name, 160);
  if (!d.name) throw bad("err.nameRequired");
  if ("kind" in b) d.kind = CONTRACTOR_KINDS.includes(b.kind) ? b.kind : "other";
  for (const k of ["taxId", "contact", "phone", "email", "contractNo", "note", "address"]) if (k in b) d[k] = clean(b[k], k === "note" ? 2000 : 200);
  if ("contractUntil" in b) d.contractUntil = dateMs(b.contractUntil);
  if ("slaHours" in b) d.slaHours = num(b.slaHours);
  if ("classIds" in b) d.classIds = Array.isArray(b.classIds) ? b.classIds.slice(0, 100) : [];
  if ("active" in b) d.active = !!b.active;
  d.updatedAt = ctx.now;
  return d;
}

// ---------- repair requests ----------
// A site reports what is wrong (with photos), the request gets a due time from its priority, someone takes it,
// it may become a repair operation, and it is closed with a comment. Everything is in its thread.

async function requestNo(store, now) {
  const y = new Date(now).getUTCFullYear();
  return `R${y}-${String(await nextSeq(store, `req${y}`)).padStart(5, "0")}`;
}

async function requests(C, M, id, sub, b, q) {
  const { store, ctx, settings, perms, need, needSite, inScope } = C;
  const manage = perms.has("request_manage");
  const visible = (r) => inScope(r.siteId) && (manage || r.createdBy?.id === ctx.user.id || perms.has("repair") || perms.has("request"));
  if (M === "GET" && !id) {
    need("request");
    let items = (await store.list("requests")).filter(visible);
    if (q.get("status")) { const st = q.get("status").split(","); items = items.filter((r) => st.includes(r.status)); }
    else if (q.get("open") === "1") items = items.filter((r) => REQUEST_OPEN.includes(r.status));
    if (q.get("site")) items = items.filter((r) => r.siteId === q.get("site"));
    if (q.get("unit")) items = items.filter((r) => r.unitId === q.get("unit"));
    if (q.get("mine") === "1") items = items.filter((r) => r.createdBy?.id === ctx.user.id);
    if (q.get("assigned") === "1") items = items.filter((r) => r.assigneeId === ctx.user.id);
    if (q.get("overdue") === "1") items = items.filter((r) => REQUEST_OPEN.includes(r.status) && r.dueAt && r.dueAt < ctx.now);
    items.sort((a, b) => (REQUEST_OPEN.includes(b.status) - REQUEST_OPEN.includes(a.status)) || (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || b.createdAt - a.createdAt);
    return { items: items.slice(0, Math.min(Number(q.get("limit") || 500), 5000)), total: items.length };
  }
  if (M === "GET") {
    need("request");
    const r = await store.get("requests", id);
    if (!r || !visible(r)) throw new Fail(404, "err.notFound");
    return r;
  }
  if (M === "POST" && !id) {
    need("request");
    const site = await store.get("sites", b.siteId);
    if (!site) throw bad("err.siteRequired");
    needSite(site.id);
    let unit = null;
    if (b.unitId) { unit = await store.get("units", b.unitId); if (!unit || unit.siteId !== site.id) throw bad("err.unitMissing", { id: b.unitId }); }
    checkProtocol(settings, "request", b);
    const title = clean(b.title, 160);
    if (!title) throw bad("err.titleRequired");
    const priority = PRIORITIES.includes(b.priority) ? b.priority : "normal";
    const r = {
      id: ctx.newId(), no: await requestNo(store, ctx.now), title, text: clean(b.text, 4000), priority, status: "new",
      siteId: site.id, unitId: unit?.id ?? null, unitInv: unit?.invNo ?? null, photos: photosOf(b),
      createdBy: { id: ctx.user.id, name: ctx.user.name }, createdAt: ctx.now, updatedAt: ctx.now,
      dueAt: ctx.now + (settings.sla[priority] ?? 72) * 3600e3, assigneeId: null, contractorId: null, opIds: [], thread: [],
    };
    await store.put("requests", r);
    await logChange(C, "requests", null, r);
    notify(C, "request_new", null, { no: r.no, title: r.title, site: site.name, priority: PRIORITY_L[priority] }, { perm: "request_manage", site: site.id }, `#/requests/${r.id}`);
    await flushNotices(C);
    ctx.out.events.push({ event: "request.created", data: { id: r.id, no: r.no, priority, siteId: site.id } });
    return r;
  }
  const r = await store.get("requests", id);
  if (!r || !visible(r)) throw new Fail(404, "err.notFound");
  const who = { id: ctx.user.id, name: ctx.user.name };
  const link = `#/requests/${r.id}`;
  if (M === "POST" && sub === "comment") {
    need("request");
    const text = clean(b.text, 4000);
    const photos = photosOf(b);
    if (!text && !photos.length) throw bad("err.emptyComment");
    const d = { ...r, thread: [...r.thread, { id: ctx.newId(), at: ctx.now, by: who, text, photos }], updatedAt: ctx.now };
    await store.put("requests", d);
    if (d.createdBy.id !== ctx.user.id) notify(C, "request_status", null, { no: d.no, title: d.title, status: { en: "new comment", ru: "новый комментарий", ka: "ახალი კომენტარი" } }, { user: d.createdBy.id }, link);
    if (d.assigneeId && d.assigneeId !== ctx.user.id) notify(C, "request_status", null, { no: d.no, title: d.title, status: { en: "new comment", ru: "новый комментарий", ka: "ახალი კომენტარი" } }, { user: d.assigneeId }, link);
    await flushNotices(C);
    return d;
  }
  if (M === "PATCH") {
    // The author may cancel their own new request; everything else is for those who manage requests.
    const own = r.createdBy?.id === ctx.user.id;
    if (!manage && !(own && b.status === "cancelled" && r.status === "new" && Object.keys(b).length === 1)) need("request_manage");
    const d = { ...r, updatedAt: ctx.now };
    const events = [];
    if ("priority" in b && PRIORITIES.includes(b.priority) && b.priority !== r.priority) { d.priority = b.priority; d.dueAt = r.createdAt + settings.sla[b.priority] * 3600e3; events.push({ kind: "priority", value: b.priority }); }
    if ("dueAt" in b) d.dueAt = dateMs(b.dueAt);
    if ("assigneeId" in b && b.assigneeId !== r.assigneeId) {
      if (b.assigneeId && !(await store.get("members", b.assigneeId))) throw bad("err.notFound");
      d.assigneeId = b.assigneeId || null;
      if (d.assigneeId && d.status === "new") d.status = "assigned";
      events.push({ kind: "assignee", value: d.assigneeId });
      if (d.assigneeId) notify(C, "request_assigned", null, { no: d.no, title: d.title, due: d.dueAt ? new Date(d.dueAt).toISOString().slice(0, 16).replace("T", " ") : "—" }, { user: d.assigneeId }, link);
    }
    if ("contractorId" in b && b.contractorId !== r.contractorId) { d.contractorId = b.contractorId || null; events.push({ kind: "contractor", value: d.contractorId }); }
    if ("status" in b && REQUEST_STATUS.includes(b.status) && b.status !== r.status) {
      if (["done", "cancelled"].includes(b.status) && !clean(b.note) && b.status === "done" && !r.thread.length) throw bad("err.closeNote");
      d.status = b.status;
      if (["done", "cancelled"].includes(b.status)) d.closedAt = ctx.now; else d.closedAt = null;
      events.push({ kind: "status", value: b.status });
      if (d.createdBy.id !== ctx.user.id) notify(C, "request_status", null, { no: d.no, title: d.title, status: STATUS_L[b.status] }, { user: d.createdBy.id }, link);
    }
    // A status that changed on its own (taken by someone) is news for the author too.
    if (!("status" in b) && d.status !== r.status && d.createdBy.id !== ctx.user.id) notify(C, "request_status", null, { no: d.no, title: d.title, status: STATUS_L[d.status] }, { user: d.createdBy.id }, link);
    if (events.length || clean(b.note)) d.thread = [...r.thread, { id: ctx.newId(), at: ctx.now, by: who, text: clean(b.note, 4000), photos: photosOf(b), events }];
    await store.put("requests", d);
    await logChange(C, "requests", r, d);
    await flushNotices(C);
    ctx.out.events.push({ event: "request.updated", data: { id: d.id, no: d.no, status: d.status } });
    return d;
  }
  if (M === "POST" && sub === "repair") {
    // The unit of the request goes to repair: an operation linked both ways.
    need("repair");
    if (!r.unitId) throw bad("err.requestNoUnit");
    const c = r.contractorId ? await store.get("contractors", r.contractorId) : null;
    const op = await createOp(C, { kind: "repair", unitIds: [r.unitId], reason: b.reason || "fault", vendor: c?.name ?? b.vendor ?? "", contractorId: c?.id ?? null, requestId: r.id, expectedAt: b.expectedAt ?? r.dueAt, note: clean(b.note, 2000) || `${r.no}: ${r.title}`, photos: b.photos ?? r.photos });
    const d = { ...r, opIds: [...r.opIds, op.id], status: r.status === "new" || r.status === "assigned" ? "in_progress" : r.status, updatedAt: ctx.now,
      thread: [...r.thread, { id: ctx.newId(), at: ctx.now, by: who, text: "", photos: [], events: [{ kind: "op", value: op.id, no: op.no }] }] };
    await store.put("requests", d);
    if (d.status !== r.status && d.createdBy.id !== ctx.user.id) { ctx.out.notices = []; notify(C, "request_status", null, { no: d.no, title: d.title, status: STATUS_L[d.status] }, { user: d.createdBy.id }, link); await flushNotices(C); }
    return { request: d, op };
  }
  throw new Fail(405, "err.method");
}

// ---------- IT records ----------
// Licenses with seats given to units or employees, SIM cards, domains and certificates (checked by the server),
// subscriptions. Secrets (license keys, PIN / PUK) are sealed by the server and shown only on request.

const MASK = "••••••";
function maskAsset(a) {
  if (!a.secrets) return a;
  return { ...a, secrets: Object.fromEntries(Object.keys(a.secrets).map((k) => [k, a.secrets[k] ? MASK : ""])) };
}

async function assetDoc(C, b, old) {
  const { ctx } = C;
  const d = old ? { ...old } : { id: ctx.newId(), kind: ASSET_KINDS.includes(b.kind) ? b.kind : "license", assigned: [], secrets: {}, createdAt: ctx.now, archived: false };
  if ("kind" in b && !old) d.kind = ASSET_KINDS.includes(b.kind) ? b.kind : "license";
  if ("name" in b) d.name = clean(b.name, 200);
  if (!d.name) throw bad("err.nameRequired");
  for (const k of ["vendor", "plan", "number", "iccid", "operator", "host", "note", "account", "contractNo"]) if (k in b) d[k] = clean(b[k], k === "note" ? 2000 : 200);
  if ("host" in b) d.host = clean(b.host, 253).toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "");
  if ("seats" in b) d.seats = num(b.seats);
  if ("until" in b) d.until = dateMs(b.until);
  if ("siteId" in b) d.siteId = b.siteId || null;
  if ("cost" in b) d.cost = b.cost?.minor != null ? { minor: Math.round(b.cost.minor), cur: clean(b.cost.cur, 3) } : null;
  if ("period" in b) d.period = ["month", "year", "once"].includes(b.period) ? b.period : "once";
  if ("autoCheck" in b) d.autoCheck = !!b.autoCheck && ["domain", "cert"].includes(d.kind);
  if ("archived" in b) d.archived = !!b.archived;
  if ("assigned" in b) d.assigned = (Array.isArray(b.assigned) ? b.assigned : []).filter((x) => x?.unitId || x?.employeeId).slice(0, 5000).map((x) => ({ unitId: x.unitId || null, employeeId: x.employeeId || null }));
  if (b.secrets) {
    d.secrets = { ...(d.secrets ?? {}) };
    for (const k of SECRET_FIELDS) if (k in b.secrets && b.secrets[k] !== MASK) d.secrets[k] = b.secrets[k] ? (ctx.seal ? ctx.seal(String(b.secrets[k]).slice(0, 500)) : String(b.secrets[k]).slice(0, 500)) : "";
  }
  d.updatedAt = ctx.now;
  return d;
}

async function assets(C, M, id, sub, b) {
  const { store, ctx, need } = C;
  need("it");
  if (M === "GET" && !id) return { items: (await store.list("assets")).map(maskAsset) };
  if (M === "GET") { const a = await store.get("assets", id); if (!a) throw new Fail(404, "err.notFound"); return maskAsset(a); }
  if (M === "POST" && !id) { const d = await assetDoc(C, b, null); await store.put("assets", d); await logChange(C, "assets", null, maskAsset(d)); return maskAsset(d); }
  const old = await store.get("assets", id);
  if (!old) throw new Fail(404, "err.notFound");
  if (M === "POST" && sub === "reveal") {
    const v = old.secrets?.[b.field];
    // Who looked at a secret is written to the change log.
    await store.put("changes", { id: ctx.newId(), at: ctx.now, by: { id: ctx.user.id, name: ctx.user.name }, coll: "assets", docId: old.id, label: old.name, act: "reveal", diff: { [b.field]: [MASK, MASK] } });
    return { value: v ? (ctx.open ? ctx.open(v) : v) : "" };
  }
  if (M === "POST" && sub === "checked") {
    // The server's check of a domain or certificate.
    const d = { ...old, checked: { at: ctx.now, ok: !!b.ok, until: dateMs(b.until), issuer: clean(b.issuer, 200), error: clean(b.error, 300), names: (b.names ?? []).slice(0, 20) }, updatedAt: ctx.now };
    await store.put("assets", d);
    return maskAsset(d);
  }
  if (M === "PATCH") { const d = await assetDoc(C, b, old); await store.put("assets", d); await logChange(C, "assets", maskAsset(old), maskAsset(d)); return maskAsset(d); }
  if (M === "DELETE") { await store.del("assets", id); await logChange(C, "assets", maskAsset(old), null); return { ok: true }; }
  throw new Fail(405, "err.method");
}
