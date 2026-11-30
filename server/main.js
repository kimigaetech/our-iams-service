// KimigaeTech IAMS: the platform (center) and a cell with the organizations, plain Bun, SQLite, sharp.
//   bun server/main.js            the center with its local cell (PORT, DATA_DIR, APP_URL, SECRET_KEY, CELL_ID)
//   bun server/main.js --cell     a cell on another server: its organizations only (CELL_ID, CELL_SECRET, APP_URL)
//   bun server/main.js --demo     the center with sample clients, organizations, invoices and the payment
//                                 stand-in; fresh data on every start, every account on the sign-in page
import { join, normalize } from "node:path";
import { mkdirSync, rmSync, existsSync } from "node:fs";
import { openDb, makeConfig } from "./db.js";
import { makeBox, randomToken } from "./secrets.js";
import { rates } from "./rates.js";
import { makeMail } from "./mail/mail.js";
import { systemResolver, dohResolver } from "./mail/dns.js";
import { makeTelegram } from "./telegram.js";
import { makeCell, remoteCell } from "./cell.js";
import { makeCenter } from "./center.js";
import { makeLedger } from "./billing/ledger.js";
import { makeMockPay, mockBilling } from "./billing/mock.js";
import { json, fail } from "./http.js";
import { BRAND } from "../shared/brand.js";

const DEMO = process.argv.includes("--demo") || process.env.DEMO === "1";
const CELL_ONLY = process.argv.includes("--cell");
/** The payment stand-in without the demo data (tests, a staging server): MOCKPAY=1. */
const MOCKPAY = DEMO || process.env.MOCKPAY === "1";
const PORT = Number(process.env.PORT || (DEMO ? 8791 : 8790));
const DATA = process.env.DATA_DIR || (DEMO ? "data/demo" : "data");
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const CELL_ID = (process.env.CELL_ID || "eu").toLowerCase();
const ROOT = join(import.meta.dir, "..");
const STARTED = Date.now();

if (DEMO && process.env.DEMO_KEEP !== "1") rmSync(DATA, { recursive: true, force: true });
mkdirSync(DATA, { recursive: true });
const box = makeBox(DATA);
const db = openDb(join(DATA, CELL_ONLY ? "cell-mail.sqlite" : "center.sqlite"));
const config = makeConfig(db);
const mail = makeMail({ db, config, box, appHost: new URL(APP_URL).hostname, resolver: systemResolver, checkResolver: dohResolver() });
mail.setConf = (m) => config.set("mail", m);
if (DEMO && !config.get("mail", null)) config.set("mail", { mode: "log" });
// The first mode of mail on a new server (log | direct | relay); later it is set in the console.
if (!DEMO && process.env.MAIL_MODE && !config.get("mail", null)) config.set("mail", { mode: process.env.MAIL_MODE });

// ---------- cells ----------
let cellSecret = process.env.CELL_SECRET || "";
if (!cellSecret) {
  cellSecret = box.open(config.get("cellSecret", { v: "" }).v);
  if (!cellSecret) { cellSecret = randomToken(32); config.set("cellSecret", { v: box.seal(cellSecret) }); }
}
const local = makeCell({ id: CELL_ID, region: process.env.CELL_REGION || "EU", dir: join(DATA, "cells", CELL_ID), origin: APP_URL, mail, box, secret: cellSecret, platformUrl: process.env.PLATFORM_URL || APP_URL });

let center = null, ledger = null, mock = null, telegram = null;
if (!CELL_ONLY) {
  telegram = makeTelegram({ config, box, appUrl: APP_URL, demo: DEMO });
  const cells = {
    local, all: new Map([[local.id, local]]),
    forRegion(cellId) { return this.all.get(cellId) ?? local; },
    secretOf(id) { return id === local.id ? cellSecret : box.open(db.query("SELECT secret FROM cells WHERE id = ?").get(id)?.secret ?? ""); },
    async list() {
      const out = [];
      for (const c of this.all.values()) {
        let info = null;
        try { info = await c.info(); } catch (e) { info = { error: e.message }; }
        out.push({ id: c.id, region: c.region, local: c.local, url: c.local ? APP_URL : c.url, info });
      }
      return out;
    },
    add(b) {
      const id = String(b.id ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20);
      if (!id || this.all.has(id) || !/^https?:\/\//.test(b.url ?? "") || String(b.secret ?? "").length < 16) throw Object.assign(new Error("err.cell"), { status: 400 });
      db.query("INSERT INTO cells(id, region, url, secret, local, created_at) VALUES (?, ?, ?, ?, 0, ?)").run(id, String(b.region ?? "EU").toUpperCase(), b.url, box.seal(b.secret), Date.now());
      const c = remoteCell({ id, region: String(b.region ?? "EU").toUpperCase(), url: b.url, secret: b.secret });
      this.all.set(id, c);
      void c.config({ mail: config.get("mail", {}) }).catch(() => {});
      return { id, region: c.region, url: c.url };
    },
  };
  center = makeCenter({ db, config, box, mail, telegram, appUrl: APP_URL, demo: DEMO, rootDir: ROOT, cells, demoAccounts: [] });
  db.query("INSERT OR IGNORE INTO cells(id, region, url, local, created_at) VALUES (?, ?, ?, 1, ?)").run(local.id, local.region, APP_URL, Date.now());
  for (const r of db.query("SELECT * FROM cells WHERE local = 0").all()) cells.all.set(r.id, remoteCell({ id: r.id, region: r.region, url: r.url, secret: box.open(r.secret) }));
  if (MOCKPAY) mock = makeMockPay({ appUrl: APP_URL });
  ledger = makeLedger({ db, config, box, mail, appUrl: APP_URL, center });
  center.useLedger(ledger);
  if (MOCKPAY) ledger.setProviderConf(mockBilling(APP_URL, mock));
  if (DEMO) {
    const { seedDemo } = await import("./demo.js");
    center.setDemoAccounts(await seedDemo({ center, ledger, db, local, mock, appUrl: APP_URL }));
  }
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
const SECURITY = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin" };

async function staticFile(rel) {
  let base = join(ROOT, "public");
  if (VENDOR[rel]) return (await Bun.file(VENDOR[rel]).exists()) ? new Response(Bun.file(VENDOR[rel]), { headers: { "Content-Type": TYPES[".js"], "Cache-Control": "public, max-age=86400" } }) : new Response("Not found", { status: 404 });
  if (rel.startsWith("/shared/")) { base = join(ROOT, "shared"); rel = rel.slice(7); }
  if (rel === "/" || !rel.includes(".")) rel = "/index.html";
  const full = normalize(join(base, rel));
  if (!full.startsWith(base)) return new Response("Forbidden", { status: 403 });
  const f = Bun.file(full);
  const ext = full.slice(full.lastIndexOf("."));
  return (await f.exists())
    ? new Response(f, { headers: { "Content-Type": TYPES[ext] ?? "application/octet-stream", "Cache-Control": "no-cache", "Content-Security-Policy": CSP, ...SECURITY, ...(rel === "/sw.js" ? { "Service-Worker-Allowed": "/" } : {}) } })
    : new Response("Not found", { status: 404 });
}

/** The default payment link of Paddle: Paddle.js opens the checkout of ?_ptxn=… on this page. */
function paddlePage() {
  const c = ledger.providerConf().paddle;
  const env = c.env === "live" ? "" : `Paddle.Environment.set("sandbox");`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${BRAND.name} · payment</title>
<script src="https://cdn.paddle.com/paddle/v2/paddle.js"></script></head><body style="font:15px system-ui;background:#f3f2ee;display:grid;place-items:center;min-height:100vh">
<p>Opening the checkout…</p><script>${env}Paddle.Initialize({ token: ${JSON.stringify(c.clientToken)}, eventCallback: function (e) { if (e.name === "checkout.completed" || e.name === "checkout.closed") location.href = "/#/invoices"; } });</script></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.paddle.com; frame-src https://*.paddle.com; connect-src https://*.paddle.com; style-src 'unsafe-inline' https://*.paddle.com; img-src * data:", ...SECURITY } });
}

// ---------- requests ----------
async function route(req, url, srv) {
  const path = url.pathname;
  if (path === "/api/health") return health();
  if (path === "/api/metrics") return metrics(req);
  if (path.startsWith("/cell/v1/")) return local.remote(req, url);

  // An organization: /o/<number>/… ; a short name redirects to the number.
  const om = path.match(/^\/o\/([\w-]+)(\/.*)?$/);
  if (om) {
    const ref = om[1];
    const rest = om[2] ?? "/";
    if (!/^\d+$/.test(ref)) {
      const o = center && db.query("SELECT n FROM orgs WHERE slug = ? AND status != 'deleted'").get(ref.toLowerCase());
      return o ? new Response(null, { status: 302, headers: { Location: `/o/${o.n}${rest}${url.search}` } }) : new Response("Not found", { status: 404 });
    }
    if (center) {
      const o = center.orgByN(ref);
      if (!o || o.status === "deleted") return rest.startsWith("/api/") ? fail(404, "err.orgNotFound") : new Response(null, { status: 302, headers: { Location: "/#/?org=missing" } });
      const cell = center.orgRow(o.id) && (o.cell === local.id ? local : null);
      if (!cell) {
        const remote = db.query("SELECT url FROM cells WHERE id = ?").get(o.cell)?.url;
        if (remote) return new Response(null, { status: 307, headers: { Location: `${remote.replace(/\/$/, "")}${path}${url.search}` } });
      }
    }
    if (rest === "/") {
      if (!path.endsWith("/")) return new Response(null, { status: 301, headers: { Location: `${path}/${url.search}` } });
      return staticFile("/index.html");
    }
    if (rest.startsWith("/api/")) return local.handle(req, url, srv, ref, rest.slice(5));
    return staticFile(rest);
  }

  if (path.startsWith("/mockpay/") && mock) return mock.handle(req, url);
  if (CELL_ONLY) return new Response("Not found", { status: 404 });
  if (path === "/pay/paddle") return paddlePage();
  if (path === "/whatsnew.json") {
    const w = center.content("whatsnew", null);
    if (w) return json(w);
  }
  if (path.startsWith("/api/")) {
    const p = path.slice(5);
    if (p === "rates") return json(await rates(), 200, { "Cache-Control": "public, max-age=3600" });
    const pay = await ledger.payRoutes(req, url, p);
    if (pay) return pay;
    return center.api(req, url, srv, p);
  }
  return staticFile(decodeURIComponent(path));
}

function health() {
  try {
    const q = db.query("SELECT count(*) n FROM mail_queue WHERE status = 'queued' AND created_at < ?").get(Date.now() - 3600e3).n;
    return json({ ok: true, uptime: Math.round((Date.now() - STARTED) / 1000), mailStuck: q, cell: local.id, center: !CELL_ONLY });
  } catch (e) {
    return json({ ok: false, error: String(e.message ?? e) }, 503);
  }
}
function metrics(req) {
  const tok = process.env.METRICS_TOKEN;
  if (tok && req.headers.get("authorization") !== `Bearer ${tok}`) return fail(401, "err.auth");
  if (!tok && !["127.0.0.1", "::1", "localhost"].includes(new URL(req.url).hostname)) return fail(404, "err.notFound");
  const one = (sql) => { try { return db.query(sql).get().n; } catch { return 0; } };
  const lines = [
    ["iams_uptime_seconds", Math.round((Date.now() - STARTED) / 1000)],
    ["iams_accounts", one("SELECT count(*) n FROM accounts")],
    ["iams_orgs", one("SELECT count(*) n FROM orgs WHERE status != 'deleted'")],
    ["iams_orgs_active", one("SELECT count(*) n FROM orgs WHERE status = 'active'")],
    ["iams_invoices_open", one("SELECT count(*) n FROM invoices WHERE status = 'open'")],
    ["iams_mail_queued", one("SELECT count(*) n FROM mail_queue WHERE status = 'queued'")],
    ["iams_mail_failed", one("SELECT count(*) n FROM mail_queue WHERE status = 'failed'")],
  ];
  return new Response(lines.map(([k, v]) => `# TYPE ${k} gauge\n${k} ${v}`).join("\n") + "\n", { headers: { "Content-Type": "text/plain; version=0.0.4", "Cache-Control": "no-store" } });
}

const server = Bun.serve({
  port: PORT,
  // Behind a proxy on the same server: HOST=127.0.0.1 keeps the port off the network.
  ...(process.env.HOST ? { hostname: process.env.HOST } : {}),
  maxRequestBodySize: 200 * 1024 * 1024,
  async fetch(req, srv) {
    const url = new URL(req.url);
    try { return await route(req, url, srv); }
    catch (e) { console.error(e); return fail(500, "err.server"); }
  },
});

// ---------- background ----------
async function hourly() {
  try {
    if (center) {
      db.query("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
      db.query("DELETE FROM tokens WHERE expires_at < ?").run(Date.now() - 86400e3);
      await center.lifecycle();
      await ledger.renewals();
    }
    await local.hourly();
    if (center) await center.refreshUsage();
  } catch (e) { console.error("hourly", e); }
}
mail.start();
setInterval(() => local.tick(), 10e3);
setInterval(() => void hourly(), 3600e3);
setTimeout(() => void hourly(), DEMO ? 1000 : 5000);
if (telegram && !DEMO) void telegram.start();

export { db, config, box, mail, center, ledger, local, server, mock, APP_URL, DEMO };
console.log(`${BRAND.name} ${CELL_ONLY ? `cell ${CELL_ID}` : DEMO ? "demo" : "platform"} on ${APP_URL}`);
if (center && !DEMO) { const link = center.ownerSetup(); if (link) console.log(`No owner of the platform yet. One-time setup link (7 days): ${link}`); }
