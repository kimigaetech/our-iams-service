// `demo` backend in the browser: IndexedDB store + the shared core. Nothing is sent to the server.
// The first sign-in fills the books from the reference database (data/reference.json on the demo server)
// or, without one, from the retail structure template, with the demo accounts. "Reset demo" wipes it.
import { handle, Fail, sweep } from "/shared/core.js";
import { initInstance, memberDoc, DEMO_ACCOUNTS, DEMO_NAME } from "/shared/instance.js";
import { DEFAULT_TEMPLATES } from "/shared/model.js";

const DB = "iams-demo";
let idb = null;
const cache = new Map(); // coll → Map(id → doc)
const urls = new Map();
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

async function openIdb() {
  if (idb) return idb;
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore("docs", { keyPath: "k" });
    r.result.createObjectStore("files", { keyPath: "id" });
  };
  idb = await req(r);
  return idb;
}

const coll = (c) => { if (!cache.has(c)) cache.set(c, new Map()); return cache.get(c); };
// Writes resolve when IndexedDB has committed them, so a reload right after an action never loses it.
const done = (tx) => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error); });
const store = {
  list: (c) => [...coll(c).values()],
  get: (c, id) => { const d = coll(c).get(id); return d ? structuredClone(d) : null; },
  put: async (c, doc) => {
    coll(c).set(doc.id, structuredClone(doc));
    const tx = idb.transaction("docs", "readwrite");
    tx.objectStore("docs").put({ k: `${c}/${doc.id}`, c, d: structuredClone(doc) });
    await done(tx);
    return doc;
  },
  del: async (c, id) => {
    coll(c).delete(id);
    const tx = idb.transaction("docs", "readwrite");
    tx.objectStore("docs").delete(`${c}/${id}`);
    await done(tx);
  },
  tx: async (fn) => fn(),
};

export async function open(config) {
  await openIdb();
  cache.clear();
  for (const row of await req(idb.transaction("docs").objectStore("docs").getAll())) coll(row.c).set(row.d.id, row.d);
  if (!store.get("meta", "demo")) {
    // A first sign-in that was interrupted leaves part of the template: start it over.
    if (cache.size) { await wipe(); await openIdb(); }
    await seed(config);
  }
  // Time-based notices (maintenance, warranty) as the server's hourly sweep would write them.
  await sweep(store, { user: { id: "system", name: "system", kind: "admin", sites: [] }, now: Date.now(), newId }).catch(() => {});
}

async function seed(config) {
  const now = Date.now();
  let ref = null;
  if (config?.reference) ref = await fetch("/api/demo/reference").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (ref?.format === "iams") {
    for (const [c, docs] of Object.entries(ref)) if (Array.isArray(docs) && c !== "members" && c !== "prefs") for (const d of docs) await store.put(c, d);
  } else {
    await initInstance(store, { preset: "retail", newId, now, name: DEMO_NAME });
  }
  const s = store.get("settings", "main");
  await store.put("settings", { ...s, company: { ...(s.company ?? {}), name: DEMO_NAME } });
  const templates = s.templates ?? DEFAULT_TEMPLATES;
  for (const a of DEMO_ACCOUNTS) {
    const tpl = templates.find((x) => x.id === a.template);
    await store.put("members", { ...memberDoc({ ...a, perms: tpl?.perms ?? [], template: a.template ?? null, now }) });
  }
  await store.put("meta", { id: "demo", createdAt: now });
}

export async function wipe() {
  await openIdb();
  const tx = idb.transaction(["docs", "files"], "readwrite");
  tx.objectStore("docs").clear();
  tx.objectStore("files").clear();
  await new Promise((ok) => (tx.oncomplete = ok));
  cache.clear();
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
}

function me() {
  const accId = localStorage.getItem("iams.demoUser");
  const acc = DEMO_ACCOUNTS.find((a) => a.id === accId) ?? DEMO_ACCOUNTS[0];
  const m = store.get("members", acc.id);
  if (!m || m.active === false) throw new Fail(401, "err.auth");
  return {
    user: { id: m.id, kind: m.kind, login: m.login, email: m.email, name: m.name, lang: null, perms: m.perms ?? [], sites: m.sites ?? [], verified: true, twofa: "", hasPassword: true, root: false, telegram: null },
    session: { method: "demo", strong: true }, emailMode: "off", pending: !!m.pending, gates: [], need2fa: false,
    name: store.get("settings", "main")?.company?.name || DEMO_NAME,
    member: m,
  };
}

export async function request(method, path, body = {}) {
  try {
    const M = method.toUpperCase();
    if (path === "auth/me") { const { member, ...rest } = me(); void member; return rest; }
    if (path === "auth/signout") { localStorage.removeItem("iams.demoUser"); return { ok: true }; }
    if (path === "auth/profile") { const { member } = me(); await store.put("members", { ...member, name: body.name || member.name }); return { ok: true }; }
    // What only a server has (sessions, linked accounts, sign-in log, codes, support, the bot) is empty in the demo.
    if (path === "auth/sessions" || path === "auth/log") return { items: [] };
    if (path === "auth/links") return { providers: [], items: [], hasPassword: true };
    if (path.startsWith("auth/") || path.startsWith("admin/") || path.startsWith("support/") || path.startsWith("integrations/")) throw new Fail(400, "err.demoServerOnly");
    const { user, member } = me();
    if (path.startsWith("books/")) {
      // A new account in the demo has no sign-in: only its record in the books.
      if (path === "books/members" && M === "POST") body = { ...body, id: newId() };
      const ctx = { user: { id: user.id, name: member.name, kind: member.kind, perms: member.perms ?? [], sites: member.sites ?? [] }, now: Date.now(), newId };
      const r = await handle(store, ctx, M, path.slice(6), body ?? {});
      return structuredClone(r);
    }
    throw new Fail(404, "err.notFound");
  } catch (e) {
    if (e instanceof Fail) throw Object.assign(new Error(e.code), { status: e.status, code: e.code, params: e.params });
    throw e;
  }
}

/** Photos: scaled down in a canvas to WebP, kept as blobs. */
export async function saveFile(file) {
  const bmp = await createImageBitmap(file).catch(() => { throw Object.assign(new Error("err.fileImage"), { code: "err.fileImage" }); });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await c.convertToBlob({ type: "image/webp", quality: 0.82 });
  const id = `l${newId()}`;
  await openIdb();
  await req(idb.transaction("files", "readwrite").objectStore("files").put({ id, blob }));
  return id;
}
export async function fileUrl(id) {
  if (urls.has(id)) return urls.get(id);
  await openIdb();
  const row = await req(idb.transaction("files").objectStore("files").get(id));
  if (!row) return null;
  const u = URL.createObjectURL(row.blob);
  urls.set(id, u);
  return u;
}
