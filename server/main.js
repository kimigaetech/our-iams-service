// IAMS server: plain Bun, SQLite, sharp. One instance keeps the equipment books of one company.
//   bun server/main.js            the product (PORT, DATA_DIR, APP_URL, SECRET_KEY from the environment)
//   bun server/main.js --demo     the same app whose sign-in page offers demo accounts; the demo runs in the
//                                 browser (IndexedDB) and never writes to the server
import { join, normalize } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { openDb, makeStores, makeConfig } from "./db.js";
import { makeFiles } from "./files.js";
import { makeBox } from "./secrets.js";
import { rates } from "./rates.js";
import { makeMail } from "./mail/mail.js";
import { systemResolver, dohResolver } from "./mail/dns.js";
import { letter, botText } from "./mail/texts.js";
import { makeAuth } from "./auth.js";
import { makeAdmin } from "./admin.js";
import { makeTelegram } from "./telegram.js";
import { makeSupport } from "./support.js";
import { makeNotifier } from "./notify.js";
import { checkRecords } from "./netcheck.js";
import { makeIntegrations } from "./integrations.js";
import { json, fail, body, newId } from "./http.js";
import { handle, Fail, settingsOf, sweep } from "../shared/core.js";
import { initInstance, DEMO_ACCOUNTS, DEMO_NAME } from "../shared/instance.js";
import { NOTICE_KINDS } from "../shared/notices.js";
import { PRESETS } from "../shared/presets.js";
import { BRAND } from "../shared/brand.js";

const DEMO = process.argv.includes("--demo") || process.env.DEMO === "1";
const PORT = Number(process.env.PORT || (DEMO ? 8791 : 8790));
const DATA = process.env.DATA_DIR || "data";
const APP_URL = (process.env.APP_URL || (BRAND.domain.endsWith(".localhost") ? `http://${BRAND.domain}:${PORT}` : `https://${BRAND.domain}`)).replace(/\/$/, "");
const ROOT = join(import.meta.dir, "..");
const DAY = 86400e3;
const STARTED = Date.now();

mkdirSync(DATA, { recursive: true });
const db = openDb(join(DATA, "iams.sqlite"));
const stores = makeStores(db);
const store = stores.main();
const config = makeConfig(db);
const box = makeBox(DATA);
const files = makeFiles(db, join(DATA, "files"));
const mail = makeMail({ db, config, box, appHost: new URL(APP_URL).hostname, resolver: systemResolver, checkResolver: dohResolver() });
const telegram = makeTelegram({ config, box, appUrl: APP_URL, demo: DEMO });

// Empty books: settings and the retail structure template, before anybody signs in.
if (!store.get("settings", "main")) await store.tx(() => initInstance(store, { preset: "retail", newId, now: Date.now() }));
const instanceName = () => store.get("settings", "main")?.company?.name || BRAND.name;

/** The system acting in the books: sign-ups, the hourly sweep. */
const systemCtx = (now = Date.now()) => ({ user: { id: "system", name: "system", kind: "admin", sites: [] }, now, newId, out: { notices: [], events: [] } });

/** The records of accounts in the books, for the server modules that create or change accounts. */
const members = {
  async add({ id, kind, login, email, name, template, pending, perms, sites, first, by, instance }) {
    const ctx = systemCtx();
    if (by) { const m = store.get("members", by); if (m) ctx.user = { id: m.id, name: m.name, kind: m.kind, sites: [] }; }
    if (first && instance) {
      // The first administrator names the company, picks the currency and may start with sample data.
      const s = await settingsOf(store);
      s.company = { ...s.company, name: String(instance.name ?? "").trim().slice(0, 120) };
      if (["GEL", "USD", "EUR"].includes(instance.currency)) s.currency = instance.currency;
      store.put("settings", { ...s, id: "main" });
    }
    await store.tx(() => handle(store, ctx, "POST", "members", { id, kind, login, email, name, template, pending, perms, sites }));
    deliver(ctx.out.notices);
    if (first && instance?.sample) await store.tx(() => handle(store, { ...systemCtx(), user: { id, name, kind: "admin", sites: [] } }, "POST", "sample", {}));
  },
  patch(id, fields) { const m = store.get("members", id); if (m) store.put("members", { ...m, ...fields }); },
  name: instanceName,
};

const auth = makeAuth({ db, config, box, mail, telegram, appUrl: APP_URL, demo: DEMO, rootDir: ROOT, members });
const notifier = makeNotifier({ db, store, mail, telegram, appUrl: APP_URL, instanceName });
const deliver = (notices) => { if (notices?.length) void notifier(notices).catch((e) => console.error("notify", e)); };
/** A notice written by the server itself (support, sign-ups made outside the books). */
function newNotice(kind, params, aud, link) {
  const n = { id: newId(), at: Date.now(), kind, params, sev: NOTICE_KINDS[kind]?.sev ?? "info", link, aud };
  store.put("notices", n);
  deliver([n]);
}
const support = makeSupport({ db, config, mail, telegram, appUrl: APP_URL, newNotice });
const admin = makeAdmin({ db, config, box, mail, auth, telegram, appUrl: APP_URL });
const integrations = makeIntegrations({ db, store, box, call: (...a) => booksCall(...a), demo: DEMO });

/** The record of a signed-in account in the books; root is an administrator without one. */
function memberOf(s) {
  if (s.kind === "root") return { id: "root", kind: "admin", name: "root", login: "root", perms: [], sites: [], active: true, pending: false };
  return store.get("members", s.id);
}

// ---------- API ----------

async function api(req, url, server) {
  const p = url.pathname.slice(5); // after /api/
  const M = req.method;

  if (p === "config") return json({
    demo: DEMO, demoName: DEMO ? DEMO_NAME : null, demoAccounts: DEMO ? DEMO_ACCOUNTS : [],
    reference: DEMO && existsSync(join(DATA, "reference.json")),
    presets: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, v.name])),
    auth: DEMO ? { emailMode: "off", oauth: [], signup: false, first: false, require: { email: false, telegram: false }, policy: auth.conf().policy, telegram: { on: false } } : auth.publicConf(),
    name: DEMO ? DEMO_NAME : instanceName(), appUrl: APP_URL,
  });
  if (p === "health") return health();
  if (p === "metrics") return metrics(req);
  if (p === "rates") return json(await rates(), 200, { "Cache-Control": "public, max-age=3600" });
  if (p === "demo/reference" && DEMO) {
    const f = join(DATA, "reference.json");
    return existsSync(f) ? new Response(Bun.file(f), { headers: { "Content-Type": "application/json" } }) : fail(404, "err.notFound");
  }
  if (p === "telegram/webhook" && M === "POST") return telegram.webhook(req);

  // The API for other systems: a token instead of a session cookie (so no CSRF check applies).
  if (p.startsWith("v1/")) return DEMO ? fail(400, "err.demoServerOnly") : integrations.bearer(req, url);

  // OAuth start / callback and e-mail links are navigations (GET); everything that changes state is same-origin JSON.
  if (M !== "GET" && !(req.headers.get("content-type") ?? "").match(/application\/json|multipart\/form-data/)) return fail(415, "err.contentType");
  const origin = req.headers.get("origin");
  if (M !== "GET" && origin && origin !== url.origin && origin !== APP_URL) return fail(403, "err.origin");

  const pre = await auth.routes(req, url, p, M, server);
  if (pre) return pre;

  const s = auth.session(req);
  const m = s ? memberOf(s) : null;
  const isAdmin = !!(m && m.kind === "admin" && m.active !== false && !m.pending);
  const user = s && m ? { id: s.id, kind: m.kind, login: s.login, email: s.email, name: s.name, lang: s.lang, perms: m.perms ?? [], sites: m.sites ?? [] } : null;

  // Support is open to everybody: a guest writes without an account.
  if (p.startsWith("support/")) {
    if (DEMO) return fail(400, "err.demoServerOnly");
    return (await support.routes(req, p, M, { s, admin: isAdmin, user })) ?? fail(404, "err.notFound");
  }

  if (p === "auth/signout" && M === "POST") {
    if (s) db.query("DELETE FROM sessions WHERE token = ?").run(s.token);
    return json({ ok: true }, 200, { "Set-Cookie": auth.cookie("", 0) });
  }
  if (!s) return fail(401, "err.auth");
  const own = await auth.sessionRoutes(req, p, M, s);
  if (own) return own;
  if (!m || m.active === false) return fail(403, "err.noAccess");

  db.query("UPDATE users SET last_seen = ? WHERE id = ?").run(Date.now(), s.id);
  const settings = await settingsOf(store);
  const gates = auth.gates(s);
  // When the instance requires a second factor, a session works only after one (or after setting one up).
  const need2fa = !!(settings.security?.require2fa && s.kind !== "root" && !s.strong);

  if (p === "auth/me") {
    return json({
      user: { ...user, verified: !!s.email_verified_at, twofa: auth.methodOf(s), hasPassword: !!s.pass, root: s.kind === "root", telegram: s.tg_name ?? null },
      session: { method: s.method, strong: !!s.strong }, emailMode: auth.conf().emailMode,
      pending: !!m.pending, gates, need2fa, name: instanceName(),
    });
  }
  if (p.startsWith("admin/")) return isAdmin ? admin(req, p.slice(6), user) : fail(403, "err.forbidden", { perm: "settings" });
  const integ = await integrations.session(req, url, p, M, { user, admin: isAdmin });
  if (integ) return integ;

  const blocked = m.pending || gates.length || need2fa;
  if (p === "files" && M === "POST") {
    if (blocked) return fail(403, "err.notYet");
    const fd = await req.formData();
    try { return json(await files.save(fd.get("file"), newId)); }
    catch (e) { return fail(e.status ?? 500, e.code ?? "err.server"); }
  }
  if (p.startsWith("files/") && M === "GET") return files.serve(p.slice(6), url.searchParams.get("s"));

  if (p.startsWith("books/")) {
    // Until the account is approved, its channels are confirmed and the second factor is passed, only the
    // first screen loads.
    if (blocked && !(p === "books/boot" && M === "GET") && !(p === "books/prefs" && M === "PUT")) return fail(403, m.pending ? "err.pending" : need2fa ? "err.need2fa" : "err.notYet");
    return booksCall(req, url, p.slice(6), M, { user, strong: !!s.strong || s.kind === "root" });
  }
  return fail(404, "err.notFound");
}

/** One call of the core of the books, with what only the server knows: accounts, logins, letters. */
async function booksCall(req, url, rest, M, { user, strong }) {
  const b = M === "GET" ? {} : await body(req);
  const ctx = { user: { id: user.id, name: user.name, kind: user.kind, perms: user.perms, sites: user.sites }, now: Date.now(), newId, out: { notices: [], events: [] }, seal: box.seal, open: box.open };
  const settings = await settingsOf(store);
  const path = rest.split("?")[0];

  // Turning the requirement on from a session without a second factor would lock its author out.
  if (path === "settings" && M === "PUT" && b.security?.require2fa && !settings.security?.require2fa && !strong) return fail(400, "err.need2faFirst");

  // A new account: the server makes the sign-in first, then the record of permissions.
  if (path === "members" && M === "POST") {
    if (user.kind !== "admin") return fail(403, "err.forbidden", { perm: "users" });
    const r = await auth.addAccount(b, user);
    if (r instanceof Response) return r;
    return json({ ...store.get("members", r.user.id), inviteUrl: r.inviteUrl });
  }
  const mm = path.match(/^members\/(\w+)$/);
  const before = mm ? store.get("members", mm[1]) : null;
  try {
    const r = await handle(store, ctx, M, rest + url.search, b);
    if (mm && before) syncAccount(before, M === "DELETE" ? null : store.get("members", mm[1]));
    deliver(ctx.out.notices);
    if (ctx.out.events.length) void Promise.resolve(integrations.afterWrite(ctx.out)).catch((e) => console.error("hook", e));
    return json(r);
  } catch (e) {
    if (e instanceof Fail) return fail(e.status, e.code, e.params);
    console.error(e);
    return fail(500, "err.server");
  }
}

/** After an administrator changed an account's record: kind, blocking, removal, a letter on approval. */
function syncAccount(before, after) {
  const id = before.id;
  if (!after) { db.query("DELETE FROM users WHERE id = ?").run(id); return; }
  db.query("UPDATE users SET kind = ?, disabled = ? WHERE id = ? AND kind != 'root'").run(after.kind, after.active === false ? 1 : 0, id);
  if (after.active === false) db.query("DELETE FROM sessions WHERE user_id = ?").run(id);
  if (before.pending && !after.pending) {
    const u = auth.userBy.id(id);
    if (!u) return;
    if (u.tg_id && telegram.ready()) void telegram.send(u.tg_id, botText("approved", u.lang, { host: new URL(APP_URL).host, link: `${APP_URL}/#/` }));
    else if (u.email) mail.enqueue("approved", u.email, letter("approved", u.lang, { login: u.login }, `${APP_URL}/#/`));
  }
}

/** Liveness for monitors: the database answers, the mail queue is not stuck. */
function health() {
  try {
    const q = db.query("SELECT count(*) n FROM mail_queue WHERE status = 'queued' AND created_at < ?").get(Date.now() - 3600e3).n;
    return json({ ok: true, uptime: Math.round((Date.now() - STARTED) / 1000), mailStuck: q });
  } catch (e) {
    return json({ ok: false, error: String(e.message ?? e) }, 503);
  }
}

/** Prometheus text for a monitor; with METRICS_TOKEN set, only with "Authorization: Bearer <token>". */
function metrics(req) {
  const tok = process.env.METRICS_TOKEN;
  if (tok && req.headers.get("authorization") !== `Bearer ${tok}`) return fail(401, "err.auth");
  if (!tok && !["127.0.0.1", "::1", "localhost"].includes(new URL(req.url).hostname)) return fail(404, "err.notFound");
  const one = (sql) => db.query(sql).get().n;
  const lines = [
    ["iams_uptime_seconds", Math.round((Date.now() - STARTED) / 1000)],
    ["iams_accounts", one("SELECT count(*) n FROM users WHERE kind != 'root'")],
    ["iams_sessions", one("SELECT count(*) n FROM sessions")],
    ["iams_units", stores.count("units")],
    ["iams_operations", stores.count("ops")],
    ["iams_support_open", one("SELECT count(*) n FROM support_threads WHERE status != 'closed'")],
    ["iams_mail_queued", one("SELECT count(*) n FROM mail_queue WHERE status = 'queued'")],
    ["iams_mail_failed", one("SELECT count(*) n FROM mail_queue WHERE status = 'failed'")],
    ["iams_webhooks_queued", one("SELECT count(*) n FROM hook_queue WHERE status = 'queued'")],
    ["iams_webhooks_failed", one("SELECT count(*) n FROM hook_queue WHERE status = 'failed'")],
    ["iams_db_bytes", one("SELECT page_count * page_size n FROM pragma_page_count(), pragma_page_size()")],
  ];
  return new Response(lines.map(([k, v]) => `# TYPE ${k} gauge\n${k} ${v}`).join("\n") + "\n", { headers: { "Content-Type": "text/plain; version=0.0.4", "Cache-Control": "no-store" } });
}

// ---------- static ----------

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8" };
const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.googleapis.com https://*.gstatic.com https://*.google.com",
  "script-src 'self' https://maps.googleapis.com https://maps.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' https://*.googleapis.com https://*.gstatic.com",
  "media-src 'self' blob:", "worker-src 'self'",
  "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
].join("; ");
const VENDOR = { "/vendor/jsQR.js": join(ROOT, "node_modules", "jsqr", "dist", "jsQR.js") };

function staticFile(url) {
  let rel = decodeURIComponent(url.pathname);
  let base = join(ROOT, "public");
  if (VENDOR[rel]) return Bun.file(VENDOR[rel]).exists().then((ok) => (ok ? new Response(Bun.file(VENDOR[rel]), { headers: { "Content-Type": TYPES[".js"], "Cache-Control": "public, max-age=86400" } }) : new Response("Not found", { status: 404 })));
  if (rel.startsWith("/shared/")) { base = join(ROOT, "shared"); rel = rel.slice(7); }
  if (rel === "/" || !rel.includes(".")) rel = "/index.html";
  const full = normalize(join(base, rel));
  if (!full.startsWith(base)) return new Response("Forbidden", { status: 403 });
  const f = Bun.file(full);
  const ext = full.slice(full.lastIndexOf("."));
  return f.exists().then((ok) => ok
    ? new Response(f, { headers: { "Content-Type": TYPES[ext] ?? "application/octet-stream", "Cache-Control": "no-cache", "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", ...(rel === "/sw.js" ? { "Service-Worker-Allowed": "/" } : {}) } })
    : new Response("Not found", { status: 404 }));
}

const server = Bun.serve({
  port: PORT,
  maxRequestBodySize: 20 * 1024 * 1024,
  async fetch(req, srv) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith("/api/")) return await api(req, url, srv);
      return await staticFile(url);
    } catch (e) {
      console.error(e);
      return fail(500, "err.server");
    }
  },
});

// ---------- background ----------

/** Once an hour: expired sessions and tokens out, time-based notices, checks of domains and certificates. */
async function hourly() {
  db.query("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
  db.query("DELETE FROM tokens WHERE expires_at < ?").run(Date.now() - DAY);
  db.query("DELETE FROM auth_log WHERE at < ?").run(Date.now() - 365 * DAY);
  try {
    await checkRecords(store, (assetId, res) => store.tx(() => handle(store, systemCtx(), "POST", `assets/${assetId}/checked`, res)));
    deliver(await store.tx(() => sweep(store, systemCtx())));
  } catch (e) { console.error("sweep", e); }
}
if (!DEMO) {
  mail.start();
  integrations.start();
  void telegram.start();
  setInterval(() => void hourly(), 3600e3);
  setTimeout(() => void hourly(), 5000);
}

export { db, store, config, box, mail, auth, telegram, support, server, APP_URL, DEMO };
console.log(`${BRAND.name} ${DEMO ? "demo " : ""}on ${APP_URL}${DEMO ? "  (demo accounts on the sign-in page, data in the browser)" : ""}`);
