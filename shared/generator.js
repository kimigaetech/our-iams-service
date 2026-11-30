// Sample data to try everything: a small Georgian retail chain with three years of history, made through
// the same core as real work (so every number, act and notice is consistent). Everything it makes is marked
// `sample: true` and can be removed in one step.
import { handle } from "./core.js";

const SITES = [
  { code: "TB01", kind: "store", name: { ka: "მაღაზია რუსთაველი", en: "Store Rustaveli", ru: "Магазин Руставели" }, city: "Tbilisi", address: "Rustaveli Ave 12", lat: 41.6995, lng: 44.7987 },
  { code: "TB02", kind: "store", name: { ka: "მაღაზია ვაკე", en: "Store Vake", ru: "Магазин Ваке" }, city: "Tbilisi", address: "Chavchavadze Ave 37", lat: 41.7096, lng: 44.7563 },
  { code: "BT01", kind: "store", name: { ka: "მაღაზია ბათუმი", en: "Store Batumi", ru: "Магазин Батуми" }, city: "Batumi", address: "Gorgiladze St 50", lat: 41.6461, lng: 41.6396 },
  { code: "KT01", kind: "store", name: { ka: "მაღაზია ქუთაისი", en: "Store Kutaisi", ru: "Магазин Кутаиси" }, city: "Kutaisi", address: "Tsereteli St 9", lat: 42.2717, lng: 42.7058 },
  { code: "DC1", kind: "warehouse", name: { ka: "საწყობი დიდუბე", en: "Warehouse Didube", ru: "Склад Дидубе" }, city: "Tbilisi", address: "Tsereteli Ave 116", lat: 41.7356, lng: 44.7752 },
  { code: "HQ", kind: "office", name: { ka: "ოფისი", en: "Head office", ru: "Офис" }, city: "Tbilisi", address: "Kazbegi Ave 24", lat: 41.7247, lng: 44.7469 },
];
const PEOPLE = ["Nino Beridze", "Giorgi Kapanadze", "Tamar Lomidze", "Levan Gelashvili", "Davit Abashidze", "Ana Tsiklauri", "Irakli Janelidze", "Mariam Kvaratskhelia", "Luka Maisuradze", "Salome Dolidze"];
const POSITIONS = ["Store manager", "Storekeeper", "Cashier", "Technician", "Cashier", "Store manager", "IT specialist", "Accountant", "Cashier", "Store manager"];
/** [class key, model name en/ru/ka, maker, price GEL, per store, life years] */
const MODELS = [
  ["freezers", { en: "Chest freezer GTL 6105", ru: "Морозильный ларь GTL 6105", ka: "საყინულე GTL 6105" }, "Liebherr", 2450, 2, 7],
  ["multidecks", { en: "Refrigerated showcase 1.8 m", ru: "Холодильная витрина 1,8 м", ka: "მაცივარი ვიტრინა 1,8 მ" }, "Carboma", 3900, 2, 8],
  ["cabinets", { en: "Beverage cooler 500 L", ru: "Холодильный шкаф для напитков 500 л", ka: "სასმელების მაცივარი 500 ლ" }, "Frigoglass", 1850, 3, 6],
  ["terminals", { en: "POS terminal TP.touch", ru: "POS-терминал TP.touch", ka: "POS ტერმინალი TP.touch" }, "Posiflex", 2100, 3, 5],
  ["scanners", { en: "Barcode scanner Voyager 1450g", ru: "Сканер штрихкодов Voyager 1450g", ka: "შტრიხკოდის სკანერი Voyager 1450g" }, "Honeywell", 420, 3, 5],
  ["scales", { en: "Label scale CL5200", ru: "Весы с печатью этикеток CL5200", ka: "ეტიკეტის სასწორი CL5200" }, "CAS", 1650, 1, 7],
  ["cameras", { en: "IP camera 4 MP", ru: "IP-камера 4 Мп", ka: "IP კამერა 4 მპ" }, "Hikvision", 260, 4, 5],
  ["shelving", { en: "Wall shelving 2 m", ru: "Пристенный стеллаж 2 м", ka: "კედლის სტელაჟი 2 მ" }, "Racks", 580, 6, 10],
  ["network", { en: "Router RB4011", ru: "Маршрутизатор RB4011", ka: "როუტერი RB4011" }, "MikroTik", 690, 1, 5],
  ["computers", { en: "Office PC OptiPlex 7010", ru: "Офисный ПК OptiPlex 7010", ka: "ოფისის კომპიუტერი OptiPlex 7010" }, "Dell", 2300, 1, 4],
  ["hvac", { en: "Air conditioner 24000 BTU", ru: "Кондиционер 24000 BTU", ka: "კონდიციონერი 24000 BTU" }, "Daikin", 3200, 1, 8],
  ["trolleys", { en: "Shopping trolley 100 L", ru: "Тележка покупателя 100 л", ka: "მყიდველის ურიკა 100 ლ" }, "Wanzl", 190, 8, 6],
];

/** A deterministic random generator: the same day always gives the same sample. */
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export async function fillSample(store, { by, newId, now = Date.now() }) {
  const r = rng(now % 100000);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const before = await snapshot(store);
  const DAY = 86400000;
  let clock = now - 3 * 365 * DAY;
  const call = (method, path, body, at) => handle(store, { user: { id: by.id, name: by.name, kind: "admin", sites: [] }, now: at ?? clock, newId, out: { notices: [], events: [] } }, method, path, body);
  const classes = (await call("GET", "boot")).classes;
  const byKey = (k) => classes.find((c) => c.key === k) ?? classes.find((c) => !c.parent) ?? classes[0];
  // The protocol of acts is set aside while the sample is made (it has no real photos).
  const settings0 = (await call("GET", "boot")).settings;
  await call("PUT", "settings", { protocol: {} });

  const emps = [];
  for (let i = 0; i < PEOPLE.length; i++) emps.push(await call("POST", "employees", { name: PEOPLE[i], position: POSITIONS[i], phone: `+995 5${String(55000000 + i * 1371).slice(0, 8)}` }));
  const sites = [];
  for (let i = 0; i < SITES.length; i++) sites.push(await call("POST", "sites", { ...SITES[i], area: SITES[i].kind === "store" ? 300 + i * 80 : 900, managerId: emps[i % emps.length].id, responsibleId: emps[(i + 3) % emps.length].id }));
  for (const s of sites.filter((x) => x.kind === "store")) {
    await call("POST", "rooms", { siteId: s.id, name: { ka: "სავაჭრო დარბაზი", en: "Sales floor", ru: "Торговый зал" }, kind: "hall", floor: "1", w: 2400, h: 1400, fx: 0, fy: 0 });
    await call("POST", "rooms", { siteId: s.id, name: { ka: "საწყობი", en: "Back room", ru: "Подсобка" }, kind: "backroom", floor: "1", w: 800, h: 1400, fx: 2500, fy: 0 });
  }
  const models = [];
  for (const [key, name, maker, price, per, life] of MODELS) models.push({ m: await call("POST", "models", { classId: byKey(key).id, name, maker, price: { minor: price * 100, cur: "GEL" }, lifeYears: life }), per });
  const ctrs = [
    await call("POST", "contractors", { name: "Cold Service Ltd", kind: "service", phone: "+995 555 10 20 30", slaHours: 8, contractNo: "CS-2024/17" }),
    await call("POST", "contractors", { name: "Tech Solutions Georgia", kind: "it", phone: "+995 555 40 50 60", slaHours: 24 }),
  ];

  // Three years of receiving: the warehouse takes everything in, ships it to stores, stores accept.
  const stores = sites.filter((s) => s.kind === "store");
  const dc = sites.find((s) => s.kind === "warehouse");
  const units = [];
  for (const [i, { m, per }] of models.entries()) {
    clock = now - (3 * 365 - i * 20) * DAY;
    const rec = await call("POST", "ops", { kind: "receive", siteId: dc.id, modelId: m.id, qty: per * stores.length + 1, reason: "purchase", supplier: pick(["Metro Georgia", "TechnoBox", "Coldline", "Kvali Trading"]), docNo: `INV-${2023 + Math.floor(i / 5)}-${100 + i}`, acquiredAt: clock, warrantyUntil: clock + 2 * 365 * DAY, state: "in_stock" });
    for (const [k, s] of stores.entries()) {
      clock += DAY;
      const ids = rec.unitIds.slice(k * per, (k + 1) * per);
      const tr = await call("POST", "ops", { kind: "transfer", unitIds: ids, toSiteId: s.id, reason: "opening", carrier: "Own transport", vehicle: `TB-${100 + k}-AA` });
      clock += DAY / 2;
      await call("POST", `ops/${tr.id}/accept`, { state: "in_service", note: "" });
      units.push(...ids.map((id) => ({ id, siteId: s.id, model: m })));
    }
  }
  // Repairs, maintenance, a disposal waiting for a decision, an audit.
  for (let i = 0; i < 8; i++) {
    const u = pick(units);
    clock = now - (400 - i * 45) * DAY;
    try {
      await call("POST", "ops", { kind: "repair", unitIds: [u.id], reason: pick(["fault", "damage"]), vendor: ctrs[0].name, contractorId: ctrs[0].id });
      clock += (2 + Math.floor(r() * 9)) * DAY;
      await call("POST", "ops", { kind: "repair_done", unitIds: [u.id], vendor: ctrs[0].name, contractorId: ctrs[0].id, cost: { minor: (80 + Math.floor(r() * 400)) * 100, cur: "GEL" } });
    } catch { /* the unit was busy */ }
  }
  for (const s of stores) {
    clock = now - (120 + Math.floor(r() * 60)) * DAY;
    const ids = units.filter((u) => u.siteId === s.id && ["freezers", "multidecks", "cabinets"].includes(classes.find((c) => c.id === u.model.classId)?.key)).map((u) => u.id);
    if (ids.length) try { await call("POST", "ops", { kind: "service", unitIds: ids, reason: "planned", vendor: ctrs[0].name, contractorId: ctrs[0].id, cost: { minor: ids.length * 6000, cur: "GEL" }, parts: [{ name: "Condenser cleaning kit", qty: 1, cost: { minor: 2500, cur: "GEL" } }] }); } catch { /* skip */ }
  }
  clock = now - 20 * DAY;
  const old = units.find((u) => classes.find((c) => c.id === u.model.classId)?.key === "trolleys");
  if (old) try { await call("POST", "ops", { kind: "dispose", unitIds: [old.id], reason: "worn", photos: [], note: "Broken wheels and frame" }); } catch { /* skip */ }
  clock = now - 10 * DAY;
  const aud = await call("POST", "ops", { kind: "audit", siteId: stores[0].id, note: "Quarterly audit" });
  const expected = aud.unitIds.slice(0, -1);
  await call("POST", `ops/${aud.id}/mark`, { found: expected });
  clock += DAY / 4;
  await call("POST", `ops/${aud.id}/finish`, { note: "One scanner not found" });

  // Open repair requests.
  clock = now - 2 * DAY;
  const req = async (s, unit, title, priority, assign) => {
    const q = await call("POST", "requests", { siteId: s.id, unitId: unit?.id ?? null, title, text: "", priority });
    if (assign) await call("PATCH", `requests/${q.id}`, { assigneeId: by.id, contractorId: ctrs[0].id, note: "Engineer goes today" });
  };
  await req(stores[1], units.find((u) => u.siteId === stores[1].id), "The showcase does not keep the temperature", "high", true);
  clock = now - 6 * 3600000;
  await req(stores[2], null, "The entrance door does not close", "normal", false);
  await req(stores[0], units.find((u) => u.siteId === stores[0].id), "The POS terminal reboots by itself", "urgent", false);

  // IT records.
  clock = now - 200 * DAY;
  await call("POST", "assets", { kind: "license", name: "Microsoft 365 Business Standard", vendor: "Microsoft", seats: 10, until: now + 40 * DAY, cost: { minor: 4200, cur: "USD" }, period: "month" });
  await call("POST", "assets", { kind: "sim", name: "POS terminal, Store Rustaveli", operator: "Magti", number: "+995 599 00 11 22", siteId: stores[0].id, until: now + 300 * DAY });
  await call("POST", "assets", { kind: "domain", name: "Online store domain", host: "example.ge", until: now + 25 * DAY, cost: { minor: 6000, cur: "GEL" }, period: "year" });

  await call("PUT", "settings", { protocol: settings0.protocol, ...(settings0.company?.legalName ? {} : { company: { legalName: "Sample Retail LLC", taxId: "400000000", address: "Kazbegi Ave 24, Tbilisi", phone: "+995 32 2 00 00 00" } }) }, now);
  await markSample(store, before);
  return { units: units.length, sites: sites.length };
}

const COLLS = ["classes", "models", "sites", "rooms", "employees", "units", "ops", "contractors", "requests", "assets", "notices", "changes"];
async function snapshot(store) { const out = {}; for (const c of COLLS) out[c] = new Set((await store.list(c)).map((d) => d.id)); return out; }
async function markSample(store, before) {
  for (const c of COLLS) for (const d of await store.list(c)) if (!before[c].has(d.id) && !d.sample) await store.put(c, { ...d, sample: true });
}

/** Removes everything the sample made; what people added themselves stays. */
export async function removeSample(store) {
  let n = 0;
  for (const c of COLLS) for (const d of await store.list(c)) if (d.sample) { await store.del(c, d.id); n++; }
  // Units of one's own that point at removed sites or models cannot stay half-linked: they keep the ids, and
  // removal is offered only while nothing real was built on the sample.
  return { removed: n };
}

export const hasSample = async (store) => (await store.list("sites")).some((s) => s.sample) || (await store.list("units")).some((u) => u.sample);
