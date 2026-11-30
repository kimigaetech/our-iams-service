// The core over an in-memory store: the whole life of units, permissions and the "remainder" tiles.
import { test, expect } from "bun:test";
import { handle } from "../shared/core.js";
import { initInstance } from "../shared/instance.js";
import { DEFAULT_TEMPLATES } from "../shared/model.js";
import { tiles } from "../shared/tree.js";

function memStore() {
  const m = new Map();
  const c = (k) => { if (!m.has(k)) m.set(k, new Map()); return m.get(k); };
  return { list: (k) => [...c(k).values()], get: (k, id) => structuredClone(c(k).get(id) ?? null), put: (k, d) => { c(k).set(d.id, structuredClone(d)); return d; }, del: (k, id) => c(k).delete(id), tx: async (fn) => fn() };
}
let n = 0;
const newId = () => `id${++n}`;
const tpl = (id) => DEFAULT_TEMPLATES.find((x) => x.id === id).perms;
const staff = (id, name, template, sites = []) => ({ id, name, kind: "staff", perms: tpl(template), sites });
const users = {
  admin: { id: "u1", name: "Admin", kind: "admin", sites: [] },
  manager: staff("u2", "Manager", "manager"),
  store: staff("u3", "Storekeeper", "storekeeper"),
  viewer: staff("u4", "Viewer", "viewer"),
};

async function setup() {
  const s = memStore();
  await initInstance(s, { preset: "retail", newId, now: Date.now() });
  s.put("members", { id: "u1", kind: "admin", login: "admin", name: "Admin", perms: [], sites: [], active: true });
  const call = (who, method, path, body) => handle(s, { user: users[who], now: Date.now(), newId }, method, path, body);
  return { s, call };
}

test("receive → transfer → partial accept → dispose with four eyes → audit", async () => {
  const { call } = await setup();
  const boot = await call("admin", "GET", "boot");
  const freezers = boot.classes.find((c) => c.key === "freezers");
  expect(freezers).toBeTruthy();
  const a = await call("admin", "POST", "sites", { name: { ka: "მაღაზია 1" }, kind: "store", code: "TB01" });
  const b = await call("admin", "POST", "sites", { name: { en: "Warehouse" }, kind: "warehouse", code: "DC1" });
  const m = await call("admin", "POST", "models", { classId: freezers.id, name: { en: "Chest freezer 2 m" }, price: { minor: 250000, cur: "GEL" }, specs: { refrigerant: "R290" } });

  const rcv = await call("store", "POST", "ops", { kind: "receive", siteId: a.id, modelId: m.id, qty: 3, serials: "S1\nS2" });
  expect(rcv.unitIds).toHaveLength(3);
  expect(rcv.units.map((u) => u.invNo)).toEqual(["TB01-00001", "TB01-00002", "TB01-00003"]);
  const [u1, u2, u3] = rcv.unitIds;
  expect((await call("admin", "GET", `units/${u1}`)).unit.cost.minor).toBe(250000);

  // A viewer cannot operate.
  await expect(call("viewer", "POST", "ops", { kind: "transfer", unitIds: [u1], toSiteId: b.id })).rejects.toMatchObject({ code: "err.forbidden" });

  const tr = await call("store", "POST", "ops", { kind: "transfer", unitIds: [u1, u2], toSiteId: b.id });
  expect(tr.status).toBe("in_transit");
  expect((await call("admin", "GET", `units/${u1}`)).unit.state).toBe("in_transit");
  // In transit units cannot be shipped again.
  await expect(call("store", "POST", "ops", { kind: "transfer", unitIds: [u1], toSiteId: a.id })).rejects.toMatchObject({ code: "err.state" });

  const acc = await call("store", "POST", `ops/${tr.id}/accept`, { missing: [u2], state: "in_stock" });
  expect(acc.status).toBe("partial");
  const g1 = (await call("admin", "GET", `units/${u1}`)).unit;
  expect([g1.siteId, g1.state]).toEqual([b.id, "in_stock"]);
  expect((await call("admin", "GET", `units/${u2}`)).unit.state).toBe("missing");

  const dis = await call("store", "POST", "ops", { kind: "dispose", unitIds: [u3], reason: "broken", photo: "p1" });
  expect(dis.status).toBe("pending");
  await expect(call("store", "POST", `ops/${dis.id}/approve`)).rejects.toMatchObject({ code: "err.forbidden" });
  const dis2 = await call("manager", "POST", "ops", { kind: "dispose", unitIds: [u2], reason: "lost", photo: "p2" });
  await expect(call("manager", "POST", `ops/${dis2.id}/approve`)).rejects.toMatchObject({ code: "err.fourEyes" });
  await call("manager", "POST", `ops/${dis.id}/approve`);
  expect((await call("admin", "GET", `units/${u3}`)).unit.state).toBe("disposed");
  await call("admin", "POST", `ops/${dis2.id}/reject`, { note: "look again" });
  expect((await call("admin", "GET", `units/${u2}`)).unit.state).toBe("missing");

  // Audit at the warehouse: u1 is found by its serial, nothing else is expected there.
  const aud = await call("store", "POST", "ops", { kind: "audit", siteId: b.id });
  expect(aud.unitIds).toEqual([u1]);
  const mk = await call("store", "POST", `ops/${aud.id}/mark`, { code: "S1" });
  expect(mk.hit).toBe(u1);
  const fin = await call("store", "POST", `ops/${aud.id}/finish`);
  expect(fin.finished.missing).toEqual([]);

  const d = await call("admin", "GET", "dashboard");
  expect(d.byState.disposed).toBe(1);
  expect(d.total).toBe(2);
  const list = await call("admin", "GET", "units?q=chest");
  expect(list.total).toBe(2);
  const hist = await call("admin", "GET", `units/${u1}`);
  expect(hist.ops.map((o) => o.kind).sort()).toEqual(["audit", "receive", "transfer"]);
});

test("site scope limits operations", async () => {
  const { call } = await setup();
  const boot = await call("admin", "GET", "boot");
  const a = await call("admin", "POST", "sites", { name: { en: "A" }, code: "A" });
  const b = await call("admin", "POST", "sites", { name: { en: "B" }, code: "B" });
  const m = await call("admin", "POST", "models", { classId: boot.classes[0].id, name: { en: "Shelf" } });
  users.store.sites = [b.id];
  try {
    await expect(call("store", "POST", "ops", { kind: "receive", siteId: a.id, modelId: m.id, qty: 1 })).rejects.toMatchObject({ code: "err.siteScope" });
    const r = await call("store", "POST", "ops", { kind: "receive", siteId: b.id, modelId: m.id, qty: 1 });
    expect(r.unitIds).toHaveLength(1);
  } finally { users.store.sites = []; }
});

test("inheritance and remainder tiles", async () => {
  const { s, call } = await setup();
  const classes = s.list("classes");
  const ref = classes.find((c) => c.key === "refrigeration");
  const fr = classes.find((c) => c.key === "freezers");
  await call("admin", "PATCH", `classes/${fr.id}`, { pinned: true });
  const t = tiles(s.list("classes"));
  const refTile = t.find((x) => x.cls.id === ref.id);
  expect(refTile.remainder).toBe(true);
  expect(refTile.ids.has(fr.id)).toBe(false);
  expect(t.some((x) => x.cls.id === fr.id)).toBe(true);
  // Deleting a class with children is refused.
  await expect(call("admin", "DELETE", `classes/${ref.id}`)).rejects.toMatchObject({ code: "err.classHasChildren" });
});

test("notices reach the right members, the change log keeps old and new values", async () => {
  const { s, call } = await setup();
  const boot = await call("admin", "GET", "boot");
  const cls = boot.classes.find((c) => c.key === "freezers");
  const a = await call("admin", "POST", "sites", { name: { en: "A" }, code: "A" });
  const b = await call("admin", "POST", "sites", { name: { en: "B" }, code: "B" });
  const m = await call("admin", "POST", "models", { classId: cls.id, name: { en: "Freezer" } });
  const r = await call("admin", "POST", "ops", { kind: "receive", siteId: a.id, modelId: m.id, qty: 2 });
  await call("admin", "POST", "ops", { kind: "transfer", unitIds: r.unitIds, toSiteId: b.id });
  // The storekeeper may accept at B and gets the notice; the administrator made the shipment and does not.
  const sk = await call("store", "GET", "notices");
  expect(sk.items.map((n) => n.kind)).toEqual(["transfer_incoming"]);
  expect(sk.items[0].params.no).toMatch(/^\d{4}-\d{5}$/);
  expect(sk.unread).toBe(1);
  expect((await call("admin", "GET", "notices")).items).toHaveLength(0);
  // A technician has no "accept": nothing for them.
  users.tech = staff("u5", "Tech", "technician");
  expect((await call("tech", "GET", "notices")).items).toHaveLength(0);
  await call("store", "POST", "notices/read", { all: true });
  expect((await call("store", "GET", "notices")).unread).toBe(0);

  await call("admin", "PATCH", `units/${r.unitIds[0]}`, { serial: "SN-1" });
  const ch = await call("admin", "GET", `changes?coll=units&doc=${r.unitIds[0]}`);
  expect(ch.items[0].diff.serial).toEqual(["", "SN-1"]);
  await expect(call("viewer", "GET", "changes")).rejects.toMatchObject({ code: "err.forbidden" });

  // The sweep writes one maintenance notice per site and week, not more.
  const u = s.get("units", r.unitIds[1]);
  s.put("units", { ...u, state: "in_service", siteId: a.id, nextServiceAt: Date.now() - 86400000 });
  const { sweep } = await import("../shared/core.js");
  const ctx = { user: { id: "system", name: "system", kind: "admin", sites: [] }, now: Date.now(), newId };
  expect((await sweep(s, ctx)).map((n) => n.kind)).toEqual(["service_due"]);
  expect(await sweep(s, ctx)).toHaveLength(0);
});

test("protocol of acts: required photo and fields, per step", async () => {
  const { call } = await setup();
  const boot = await call("admin", "GET", "boot");
  const cls = boot.classes.find((c) => c.key === "freezers");
  const a = await call("admin", "POST", "sites", { name: { en: "A" }, code: "A" });
  const b = await call("admin", "POST", "sites", { name: { en: "B" }, code: "B" });
  const m = await call("admin", "POST", "models", { classId: cls.id, name: { en: "Freezer" } });
  await call("admin", "PUT", "settings", { protocol: { receive: ["photo", "docNo"], assign: ["photo", "room"], accept: ["photo"] } });
  await expect(call("admin", "POST", "ops", { kind: "receive", siteId: a.id, modelId: m.id, docNo: "W-1" })).rejects.toMatchObject({ code: "err.protocol", params: { field: "photo" } });
  const r = await call("admin", "POST", "ops", { kind: "receive", siteId: a.id, modelId: m.id, qty: 2, docNo: "W-1", photos: ["p1", "p2", "p1"] });
  expect(r.photos).toEqual(["p1", "p2"]);
  // Placement needs a room and a photo of it.
  await expect(call("admin", "POST", "ops", { kind: "assign", unitIds: [r.unitIds[0]], holderId: null })).rejects.toMatchObject({ code: "err.protocol" });
  const tr = await call("admin", "POST", "ops", { kind: "transfer", unitIds: r.unitIds, toSiteId: b.id });
  await expect(call("admin", "POST", `ops/${tr.id}/accept`, {})).rejects.toMatchObject({ code: "err.protocol", params: { field: "photo" } });
  const acc = await call("admin", "POST", `ops/${tr.id}/accept`, { photos: ["p3"] });
  expect(acc.accepted.photos).toEqual(["p3"]);
  // Fields that a step does not have are dropped from the settings.
  const st = await call("admin", "PUT", "settings", { protocol: { dispose: ["photo", "carrier"] } });
  expect(st.protocol.dispose).toEqual(["photo"]);
});

test("import from a spreadsheet: check first, then one receiving per site", async () => {
  const { call } = await setup();
  await call("admin", "POST", "sites", { name: { en: "Store Rustaveli" }, code: "TB01" });
  const rows = [
    { invNo: "OLD-1", class: "Refrigeration › Freezers", model: "Liebherr GTL 6105", maker: "Liebherr", site: "TB01", cost: "2 450,50", acquiredAt: "15.03.2022", state: "в работе" },
    { class: "Freezers", model: "Liebherr GTL 6105", maker: "Liebherr", site: "tb01", serial: "LB-77" },
    { class: "Furniture", model: "Chair X", site: "Warehouse Didube" },
  ];
  // Unknown model and site without permission to create them: nothing is written.
  const dry = await call("admin", "POST", "import/units", { rows, dryRun: false });
  expect(dry.done).toBe(false);
  expect(dry.errors).toBe(3);
  const ok = await call("admin", "POST", "import/units", { rows, options: { createModels: true, createSites: true }, dryRun: true });
  expect([ok.errors, ok.create.models, ok.create.sites]).toEqual([0, 2, 1]);
  const done = await call("admin", "POST", "import/units", { rows, options: { createModels: true, createSites: true } });
  expect(done.done).toBe(true);
  expect(done.ops).toHaveLength(2);
  const list = (await call("admin", "GET", "units?sort=invNo")).items;
  const old = list.find((u) => u.invNo === "OLD-1");
  expect([old.cost.minor, old.state, new Date(old.acquiredAt).toISOString().slice(0, 10)]).toEqual([245050, "in_service", "2022-03-15"]);
  expect(list.filter((u) => u.modelId === old.modelId)).toHaveLength(2);
  // The same inventory number twice is refused.
  expect((await call("admin", "POST", "import/units", { rows: [rows[0]], options: { createModels: true } })).rows[0].errors[0][0]).toBe("err.invTaken");
});

test("book value: straight line from the month after acquisition", async () => {
  const { bookValue } = await import("../shared/accounting.js");
  const u = { cost: { minor: 120000, cur: "GEL" }, acquiredAt: Date.UTC(2025, 0, 20), state: "in_service" };
  const s = { depreciation: { lifeYears: 5, salvagePct: 0, start: "next_month" } };
  const v = bookValue(u, 1, s, Date.UTC(2025, 6, 10)); // Feb…Jul: 6 of 12 months
  expect([v.months, v.accumulated, v.book]).toEqual([6, 60000, 60000]);
  expect(bookValue(u, 1, s, Date.UTC(2027, 0, 1)).book).toBe(0);
  expect(bookValue({ ...u, state: "disposed", disposedAt: Date.UTC(2025, 2, 1) }, 1, s, Date.UTC(2025, 3, 1)).book).toBe(0);
});

test("repair request: due time from priority, assignment, repair operation, overdue notice", async () => {
  const { s, call } = await setup();
  const boot = await call("admin", "GET", "boot");
  const cls = boot.classes.find((c) => c.key === "freezers");
  const a = await call("admin", "POST", "sites", { name: { en: "A" }, code: "A" });
  const m = await call("admin", "POST", "models", { classId: cls.id, name: { en: "Freezer" } });
  const r = await call("admin", "POST", "ops", { kind: "receive", siteId: a.id, modelId: m.id, state: "in_service" });
  users.req = staff("u6", "Cashier", "store", [a.id]);
  users.tech = staff("u5", "Tech", "technician");
  s.put("members", { id: "u5", kind: "staff", name: "Tech", perms: tpl("technician"), sites: [], active: true });
  await expect(call("req", "POST", "ops", { kind: "repair", unitIds: r.unitIds })).rejects.toMatchObject({ code: "err.forbidden" });
  const q = await call("req", "POST", "requests", { siteId: a.id, unitId: r.unitIds[0], title: "The freezer does not cool", priority: "urgent", photos: ["p1"] });
  expect(q.no).toMatch(/^R\d{4}-00001$/);
  expect(q.dueAt - q.createdAt).toBe(4 * 3600e3);
  // The technician manages requests and is told about the new one.
  expect((await call("tech", "GET", "notices")).items[0].kind).toBe("request_new");
  // The author cannot assign; the technician can.
  await expect(call("req", "PATCH", `requests/${q.id}`, { assigneeId: "u5" })).rejects.toMatchObject({ code: "err.forbidden" });
  const as = await call("tech", "PATCH", `requests/${q.id}`, { assigneeId: "u5", note: "On my way" });
  expect([as.status, as.thread.length]).toEqual(["assigned", 1]);
  const rep = await call("tech", "POST", `requests/${q.id}/repair`, {});
  expect([rep.op.kind, rep.op.requestId, rep.request.status]).toEqual(["repair", q.id, "in_progress"]);
  expect((await call("admin", "GET", `units/${r.unitIds[0]}`)).unit.state).toBe("under_repair");
  // The author follows the progress.
  expect((await call("req", "GET", "notices")).items.map((n) => n.kind)).toContain("request_status");
  // Past the due time the sweep tells those who manage requests and the assignee.
  const { sweep } = await import("../shared/core.js");
  const late = await sweep(s, { user: { id: "system", name: "s", kind: "admin", sites: [] }, now: q.dueAt + 60000, newId });
  expect(late.filter((n) => n.kind === "request_overdue")).toHaveLength(2);
});

test("kits, costs of repairs and maintenance, sealed secrets", async () => {
  const { call, s } = await setup();
  const boot = await call("admin", "GET", "boot");
  const cls = boot.classes.find((c) => c.key === "freezers");
  const a = await call("admin", "POST", "sites", { name: { en: "A" }, code: "A" });
  const m = await call("admin", "POST", "models", { classId: cls.id, name: { en: "PC" } });
  const r = await call("admin", "POST", "ops", { kind: "receive", siteId: a.id, modelId: m.id, qty: 3 });
  const [host, p1, p2] = r.unitIds;
  const asm = await call("admin", "POST", "ops", { kind: "assemble", hostId: host, componentIds: [p1, p2] });
  expect(asm.unitIds).toEqual([host, p1, p2]);
  expect((await call("admin", "GET", `units/${host}`)).mounted.map((u) => u.id).sort()).toEqual([p1, p2].sort());
  await expect(call("admin", "POST", "ops", { kind: "assemble", hostId: p1, componentIds: [p2] })).rejects.toMatchObject({ code: "err.kitPart" });
  await call("admin", "POST", "ops", { kind: "disassemble", hostId: host });
  expect((await call("admin", "GET", `units/${host}`)).mounted).toHaveLength(0);

  const t0 = Date.now();
  await call("admin", "POST", "ops", { kind: "repair", unitIds: [host] });
  await call("admin", "POST", "ops", { kind: "repair_done", unitIds: [host], cost: { minor: 30000, cur: "GEL" } });
  await call("admin", "POST", "ops", { kind: "service", unitIds: [p1, p2], cost: { minor: 10000, cur: "GEL" }, parts: [{ name: "Filter", qty: 2, cost: { minor: 1500, cur: "GEL" } }], meter: 1200 });
  const costs = (await call("admin", "GET", `reports/costs?from=${t0 - 1000}`)).rows;
  const byId = Object.fromEntries(costs.map((x) => [x.unitId, x]));
  expect([byId[host].repairs, byId[host].repairCost.GEL]).toEqual([1, 30000]);
  expect([byId[p1].services, byId[p1].serviceCost.GEL, byId[p1].partsCost.GEL]).toEqual([1, 5000, 1500]);

  // Secrets are sealed through ctx.seal, never returned, revealed on request (and the look is logged).
  const seal = (v) => `sealed:${v}`, open = (v) => v.replace(/^sealed:/, "");
  const it = (method, path, body) => handle(s, { user: users.admin, now: Date.now(), newId, seal, open }, method, path, body);
  const lic = await it("POST", "assets", { kind: "license", name: "Windows 11 Pro", seats: 1, secrets: { key: "AAAA-BBBB" }, assigned: [{ unitId: host }, { unitId: p1 }] });
  expect(lic.secrets.key).toBe("••••••");
  expect(s.get("assets", lic.id).secrets.key).toBe("sealed:AAAA-BBBB");
  expect((await it("POST", `assets/${lic.id}/reveal`, { field: "key" })).value).toBe("AAAA-BBBB");
  expect((await it("GET", `changes?coll=assets&doc=${lic.id}`)).items[0].act).toBe("reveal");
  // Saving the masked value keeps the secret.
  await it("PATCH", `assets/${lic.id}`, { secrets: { key: "••••••" }, note: "x" });
  expect(s.get("assets", lic.id).secrets.key).toBe("sealed:AAAA-BBBB");
  const { sweep } = await import("../shared/core.js");
  const out = await sweep(s, { user: { id: "system", name: "s", kind: "admin", sites: [] }, now: Date.now(), newId });
  expect(out.map((n) => n.kind)).toContain("license_over");
});

test("accounts: templates of permissions, approval of a sign-up, the last administrator", async () => {
  const { s, call } = await setup();
  // A staff account from a template; permissions only administrators have are never kept.
  const lev = await call("admin", "POST", "members", { login: "levan", name: "Levan", template: "storekeeper" });
  expect(lev.kind).toBe("staff");
  expect(lev.perms).toEqual(tpl("storekeeper"));
  const odd = await call("admin", "POST", "members", { login: "odd", name: "Odd", perms: ["receive", "settings", "users", "nonsense"] });
  expect(odd.perms).toEqual(["receive"]);
  await expect(call("admin", "POST", "members", { login: "levan", name: "Again" })).rejects.toMatchObject({ code: "err.loginTaken" });
  await expect(call("admin", "POST", "members", { login: "Bad Login", name: "X" })).rejects.toMatchObject({ code: "err.login" });

  // Staff never reach settings or accounts, whatever they were given.
  users.lev = { id: lev.id, name: "Levan", kind: "staff", perms: lev.perms, sites: [] };
  await expect(call("lev", "PUT", "settings", { currency: "USD" })).rejects.toMatchObject({ code: "err.forbidden" });
  await expect(call("lev", "POST", "members", { login: "x1", name: "X" })).rejects.toMatchObject({ code: "err.forbidden" });

  // A sign-up waits with no permissions; the administrators get a notice; approval gives the template.
  const p = await call("admin", "POST", "members", { login: "mariam", name: "Mariam", template: "store", pending: true });
  expect([p.pending, p.perms]).toEqual([true, []]);
  expect((await s.list("notices")).some((n) => n.kind === "signup_pending" && n.aud.perm === "users")).toBe(true);
  const ok = await call("admin", "PATCH", `members/${p.id}`, { approve: true });
  expect([ok.pending, ok.perms]).toEqual([false, tpl("store")]);
  const own = await call("admin", "PATCH", `members/${lev.id}`, { perms: ["audit"], sites: ["s1"] });
  expect([own.perms, own.sites, own.template]).toEqual([["audit"], ["s1"], "storekeeper"]);

  // Templates are edited in settings; unknown permissions are dropped.
  const st = await call("admin", "PUT", "settings", { templates: [{ id: "cashier", name: { en: "Cashier" }, perms: ["request", "users"] }] });
  expect(st.templates).toEqual([{ id: "cashier", name: { en: "Cashier" }, perms: ["request"], sites: [] }]);

  // The last administrator can be neither demoted nor removed; one cannot change oneself.
  await expect(call("admin", "PATCH", "members/u1", { kind: "staff" })).rejects.toMatchObject({ code: "err.selfKind" });
  users.second = { id: "u9", name: "Second", kind: "admin", sites: [] };
  s.put("members", { id: "u9", kind: "admin", login: "second", name: "Second", perms: [], sites: [], active: true });
  await call("second", "PATCH", "members/u1", { kind: "staff" });
  await expect(call("second", "DELETE", "members/u9")).rejects.toMatchObject({ code: "err.selfKind" });
  await expect(call("admin", "PATCH", "members/u9", { active: false })).rejects.toMatchObject({ code: "err.lastAdmin" });
});
