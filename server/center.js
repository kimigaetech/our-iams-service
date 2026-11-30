// The center of the platform: clients' accounts and their billing profiles, the platform's team, the register of
// organizations (number, short name, plan, status, cell), the bridge into an organization, the console, the
// content of the site and its legal documents. Money is in billing/ledger.js; organizations live in cells.
import { json, fail, body, newId, redirect, ipOf } from "./http.js";
import { signPayload, randomToken, hashToken } from "./secrets.js";
import { makeAuth } from "./auth.js";
import { makeAdmin } from "./admin.js";
import { makeSupport } from "./support.js";
import { DEFAULT_PLANS, planDoc, overridesDoc, effective, usageRows, WRITABLE } from "../shared/plans.js";
import { REGIONS, INSTALLS, regionOf, providersFor, PROVIDERS } from "../shared/jurisdiction.js";
import { BRAND } from "../shared/brand.js";
import { DEFAULT_LEGAL, renderLegal } from "./legal.js";

const DAY = 86400e3;
const SLUG_RE = /^[a-z][a-z0-9-]{2,30}[a-z0-9]$/;
const RESERVED = new Set(["api", "admin", "new", "demo", "help", "support", "billing", "console", "www", "static", "files"]);
export const ROLES = ["owner", "support", "billing", "content", "viewer"];
/** What each role of the team may do in the console. */
const RIGHTS = {
  owner: ["read", "orgs", "accounts", "billing", "plans", "content", "legal", "support", "team", "settings", "cells"],
  support: ["read", "support", "orgs"],
  billing: ["read", "billing", "orgs", "accounts", "plans"],
  content: ["read", "content", "legal"],
  viewer: ["read"],
};
export const DEFAULT_SETTINGS = {
  jurisdiction: "GE", invoicePrefix: "KT", graceDays: 7, readonlyDays: 30, suspendDays: 60, slugHoldDays: 30,
  seller: { name: "KimigaeTech", legalName: "", taxId: "", vatId: "", vat: false, address: "Batumi, Georgia", country: "GE", email: "kimigae.tech@gmail.com" },
  payouts: { GEL: { bank: "", holder: "", iban: "", swift: "" }, USD: { bank: "", holder: "", iban: "", swift: "" }, EUR: { bank: "", holder: "", iban: "", swift: "" } },
};

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts(
    id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'person', legal_name TEXT, tax_id TEXT, vat_id TEXT, country TEXT, address TEXT,
    region TEXT, overrides TEXT NOT NULL DEFAULT '{}', default_method TEXT, note TEXT
  );
  CREATE TABLE IF NOT EXISTS team(id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'viewer');
  CREATE TABLE IF NOT EXISTS orgs(
    id TEXT PRIMARY KEY, n INTEGER NOT NULL UNIQUE, name TEXT NOT NULL, owner_id TEXT NOT NULL, region TEXT NOT NULL,
    currency TEXT NOT NULL, cell TEXT NOT NULL, plan TEXT NOT NULL, period TEXT NOT NULL DEFAULT 'm', status TEXT NOT NULL,
    trial_until INTEGER, period_start INTEGER, period_end INTEGER, status_at INTEGER, slug TEXT UNIQUE, slug_until INTEGER,
    overrides TEXT NOT NULL DEFAULT '{}', billing TEXT NOT NULL DEFAULT '{}', pay_method TEXT, cancel_at_end INTEGER NOT NULL DEFAULT 0,
    usage TEXT NOT NULL DEFAULT '{}', usage_at INTEGER, support_until INTEGER, created_at INTEGER NOT NULL, deleted_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS orgs_owner ON orgs(owner_id);
  CREATE TABLE IF NOT EXISTS plans(id TEXT PRIMARY KEY, sort INTEGER NOT NULL DEFAULT 9, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS cells(id TEXT PRIMARY KEY, region TEXT NOT NULL, url TEXT, secret TEXT, local INTEGER NOT NULL DEFAULT 0, note TEXT, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS content(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS legal(
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'base', version INTEGER NOT NULL, lang TEXT NOT NULL DEFAULT 'en',
    title TEXT NOT NULL, body TEXT NOT NULL, published_at INTEGER NOT NULL, by TEXT
  );
  CREATE TABLE IF NOT EXISTS accepts(user_id TEXT NOT NULL, doc_id TEXT NOT NULL, at INTEGER NOT NULL, ip TEXT, PRIMARY KEY(user_id, doc_id));
  CREATE TABLE IF NOT EXISTS staff_log(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, staff_id TEXT, staff_name TEXT, action TEXT NOT NULL, target TEXT, data TEXT);
`;

/**
 *   db, config, box, mail, telegram   the center's database and services
 *   cells                             { local, all: Map(id → cell) }
 *   ledger                            set later by billing (center.ledger = …)
 */
export function makeCenter({ db, config, box, mail, telegram, appUrl, demo, demoAccounts, rootDir, cells, now = () => Date.now() }) {
  db.exec(SCHEMA);
  let theLedger = null;
  let demoList = demoAccounts ?? [];
  const ledger = () => theLedger;
  const settings = () => {
    const s = config.get("platform", DEFAULT_SETTINGS);
    s.seller = { ...DEFAULT_SETTINGS.seller, ...s.seller };
    s.payouts = { ...DEFAULT_SETTINGS.payouts, ...s.payouts };
    return s;
  };
  if (!db.query("SELECT 1 FROM plans LIMIT 1").get()) for (const p of DEFAULT_PLANS) db.query("INSERT INTO plans(id, sort, data) VALUES (?, ?, ?)").run(p.id, p.sort, JSON.stringify(p));
  if (!db.query("SELECT 1 FROM legal LIMIT 1").get()) for (const d of DEFAULT_LEGAL) db.query("INSERT INTO legal(id, kind, scope, version, lang, title, body, published_at, by) VALUES (?, ?, ?, 1, 'en', ?, ?, ?, 'system')").run(newId(), d.kind, d.scope, d.title, d.body, now());

  // ---------- accounts ----------
  const members = {
    async add({ id, kind }) {
      if (kind === "team") db.query("INSERT OR IGNORE INTO team(id, role) VALUES (?, 'viewer')").run(id);
      else db.query("INSERT OR IGNORE INTO accounts(id) VALUES (?)").run(id);
    },
    patch() {},
    name: () => BRAND.name,
  };
  if (!config.get("auth", null)) config.set("auth", { signup: true, require: { email: true, telegram: false }, emailMode: "soft", template: "client", autoApprove: true });
  const auth = makeAuth({ db, config, box, mail, telegram, appUrl, demo, rootDir, members, kinds: { first: "client", signup: "client", add: ["client", "team"] } });
  const admin = makeAdmin({ db, config, box, mail, auth, telegram, appUrl });
  const support = makeSupport({ db, config, mail, telegram, appUrl, newNotice: () => {} });

  /** A person of the team: never a client, whatever kind the first account of an empty platform would get. */
  function makeTeam(uid, role) {
    db.query("UPDATE users SET kind = 'team' WHERE id = ?").run(uid);
    db.query("DELETE FROM accounts WHERE id = ?").run(uid);
    db.query("INSERT OR REPLACE INTO team(id, role) VALUES (?, ?)").run(uid, role);
  }
  const accountOf = (uid) => db.query("SELECT * FROM accounts WHERE id = ?").get(uid);
  const roleOf = (s) => (s.kind === "root" ? "owner" : s.kind === "team" ? db.query("SELECT role FROM team WHERE id = ?").get(s.id)?.role ?? "viewer" : null);
  const may = (s, right) => !!roleOf(s) && RIGHTS[roleOf(s)].includes(right);
  const log = (s, action, target, data) => db.query("INSERT INTO staff_log(at, staff_id, staff_name, action, target, data) VALUES (?, ?, ?, ?, ?, ?)").run(now(), s.id, s.name, action, target ?? null, data ? JSON.stringify(data) : null);
  const jsonOf = (v, d) => { try { return JSON.parse(v); } catch { return d; } };

  // ---------- plans ----------
  const plans = () => db.query("SELECT data FROM plans ORDER BY sort, id").all().map((r) => JSON.parse(r.data));
  const planBy = (pid) => { const r = db.query("SELECT data FROM plans WHERE id = ?").get(pid); return r ? JSON.parse(r.data) : null; };
  const publicPlan = (p) => ({ id: p.id, name: p.name, text: p.text, prices: p.prices, limits: p.limits, features: p.features, trialDays: p.trialDays, popular: !!p.popular });

  // ---------- organizations ----------
  const orgRow = (oid) => db.query("SELECT * FROM orgs WHERE id = ?").get(oid);
  const orgByN = (n) => db.query("SELECT * FROM orgs WHERE n = ?").get(Number(n));
  const cellOf = (o) => cells.all.get(o.cell) ?? cells.local;
  function entOf(o) {
    const acc = accountOf(o.owner_id);
    const plan = planBy(o.plan);
    const e = effective(plan, jsonOf(acc?.overrides, {}), jsonOf(o.overrides, {}));
    return { status: o.status, plan: o.plan, planName: plan?.name ?? null, limits: e.limits, features: e.features, trialEnds: o.trial_until, periodEnd: o.period_end };
  }
  async function pushEnt(oid) {
    const o = orgRow(oid);
    if (!o || o.status === "deleted") return;
    try { await cellOf(o).ent({ id: o.id, ent: entOf(o) }); } catch (e) { console.error("ent", oid, e.message); }
  }
  /** Changes the status of an organization, keeps its short name for a while when it stops being active. */
  async function setStatus(oid, status, extra = {}) {
    const o = orgRow(oid);
    if (!o) return;
    const s = settings();
    const slugUntil = o.slug && status !== "active" && o.status === "active" ? now() + s.slugHoldDays * DAY : status === "active" ? null : o.slug_until;
    db.query("UPDATE orgs SET status = ?, status_at = ?, slug_until = ? WHERE id = ?").run(status, now(), slugUntil, oid);
    for (const [k, v] of Object.entries(extra)) db.query(`UPDATE orgs SET ${k} = ? WHERE id = ?`).run(v, oid);
    await pushEnt(oid);
  }
  function orgView(o, { team = false } = {}) {
    const acc = accountOf(o.owner_id);
    const e = entOf(o);
    const usage = jsonOf(o.usage, {});
    const plan = planBy(o.plan);
    const price = effective(plan, jsonOf(acc?.overrides, {}), jsonOf(o.overrides, {})).price(o.currency, o.period);
    const owner = db.query("SELECT id, name, email, login FROM users WHERE id = ?").get(o.owner_id);
    return {
      id: o.id, n: o.n, name: o.name, region: o.region, currency: o.currency, cell: o.cell, plan: o.plan, planName: plan?.name ?? null,
      period: o.period, status: o.status, trialUntil: o.trial_until, periodStart: o.period_start, periodEnd: o.period_end,
      slug: o.slug && (o.status === "active" || (o.slug_until && o.slug_until > now())) ? o.slug : null, slugUntil: o.slug_until,
      url: `${appUrl}/o/${o.n}/`, price, cancelAtEnd: !!o.cancel_at_end, payMethod: o.pay_method, billing: jsonOf(o.billing, {}),
      limits: e.limits, features: e.features, usage, rows: usageRows(e.limits, usage), usageAt: o.usage_at,
      supportUntil: o.support_until, createdAt: o.created_at, owner,
      ...(team ? { overrides: jsonOf(o.overrides, {}), accountOverrides: jsonOf(acc?.overrides, {}) } : {}),
    };
  }
  const nextN = () => (db.query("SELECT max(n) m FROM orgs").get().m ?? 1000) + 1;

  async function createOrg(s, b) {
    const acc = accountOf(s.id);
    const region = acc?.region ?? regionOf(acc?.country);
    if (!region) throw Object.assign(new Error("err.regionFirst"), { status: 400 });
    const name = String(b.name ?? "").trim().slice(0, 120);
    if (name.length < 2) throw Object.assign(new Error("err.orgName"), { status: 400 });
    const plan = planBy(b.plan) ?? plans().find((p) => p.public && !p.archived);
    const count = db.query("SELECT count(*) n FROM orgs WHERE owner_id = ? AND status != 'deleted'").get(s.id).n;
    if (count >= 20 && !demo) throw Object.assign(new Error("err.tooManyOrgs"), { status: 400 });
    const id = newId(), n = nextN();
    const e = effective(plan, jsonOf(acc?.overrides, {}), {});
    const trialUntil = now() + e.trialDays * DAY;
    const cell = cells.forRegion(REGIONS[region].cell);
    db.query("INSERT INTO orgs(id, n, name, owner_id, region, currency, cell, plan, period, status, trial_until, status_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, n, name, s.id, region, REGIONS[region].currency, cell.id, plan.id, b.period === "y" ? "y" : "m", e.trialDays ? "trial" : "readonly", trialUntil, now(), now());
    const o = orgRow(id);
    await cell.create({
      id, n, name, preset: b.preset, currency: REGIONS[region].currency, lang: s.lang, sample: !!b.sample,
      owner: { id: s.id, login: s.login, name: s.name, email: s.email_verified_at ? s.email : null, lang: s.lang }, ent: entOf(o),
    });
    return orgRow(id);
  }

  /** A link that signs the client (owner) or the team's support into an organization. */
  function bridgeUrl(o, s, role) {
    const cell = cellOf(o);
    const origin = cell.local ? appUrl : cell.url.replace(/\/$/, "");
    const t = signPayload(cells.secretOf(cell.id), { o: o.id, a: s.id, r: role, name: s.name, login: s.login, email: s.email_verified_at ? s.email : null, lang: s.lang, strong: !!s.strong, exp: now() + 60e3, nonce: randomToken(12) });
    return `${origin}/o/${o.n}/api/auth/bridge?t=${encodeURIComponent(t)}`;
  }

  /** Counts of every organization from its cell; the access its administrators gave to support. */
  async function refreshUsage() {
    for (const cell of cells.all.values()) {
      let all;
      try { all = await cell.usageAll(); } catch (e) { console.error("usage", cell.id, e.message); continue; }
      for (const [oid, u] of Object.entries(all)) db.query("UPDATE orgs SET usage = ?, usage_at = ?, support_until = ? WHERE id = ?").run(JSON.stringify(u.usage), now(), u.supportUntil || null, oid);
    }
  }

  // ---------- content and legal ----------
  const content = (key, def) => { const r = db.query("SELECT value FROM content WHERE key = ?").get(key); return r ? jsonOf(r.value, def) : def; };
  const setContent = (key, v) => db.query("INSERT INTO content(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, JSON.stringify(v));
  /** The documents in force: the newest version of each kind and scope. */
  const legalCurrent = () => db.query("SELECT l.* FROM legal l WHERE version = (SELECT max(version) FROM legal x WHERE x.kind = l.kind AND x.scope = l.scope) ORDER BY kind, scope").all();
  /** What a client must accept: the terms and the privacy notice (base and the scope of the client's region). */
  function toAccept(uid) {
    const acc = accountOf(uid);
    const scope = acc?.region === "EU" ? "eu" : acc?.region === "US" ? "us" : null;
    return legalCurrent().filter((d) => ["terms", "privacy"].includes(d.kind) && (d.scope === "base" || d.scope === scope))
      .filter((d) => !db.query("SELECT 1 FROM accepts WHERE user_id = ? AND doc_id = ?").get(uid, d.id));
  }
  function legalVars() {
    const s = settings();
    const names = { paddle: "Paddle", bog: "Bank of Georgia", paypal: "PayPal", stripe: "Stripe", transfer: "bank transfer" };
    return {
      name: BRAND.name, operator: s.seller.legalName || s.seller.name, email: s.seller.email, address: s.seller.address,
      law: INSTALLS[s.jurisdiction].law.en, sellerCountry: s.jurisdiction === "US" ? "the United States" : "Georgia",
      graceDays: s.graceDays, readonlyDays: s.readonlyDays,
      providers: [...(ledger()?.enabled() ?? [])].filter((p) => p !== "transfer").map((p) => names[p]).join(", ") || "—",
    };
  }
  const accept = (req, uid, ids) => { for (const id of ids) db.query("INSERT OR IGNORE INTO accepts(user_id, doc_id, at, ip) VALUES (?, ?, ?, ?)").run(uid, id, now(), ipOf(req)); };

  // ---------- the first owner ----------
  /** No team yet: a one-time link for the owner of the platform (printed to the server's log). */
  function ownerSetup() {
    if (db.query("SELECT 1 FROM team WHERE role = 'owner' LIMIT 1").get()) return null;
    const t = randomToken(24);
    db.query("DELETE FROM tokens WHERE kind = 'setup'").run();
    db.query("INSERT INTO tokens(id, kind, data, created_at, expires_at) VALUES (?, 'setup', '{}', ?, ?)").run(hashToken(t), now(), now() + 7 * DAY);
    return `${appUrl}/#/setup?t=${t}`;
  }

  // ---------- API ----------
  async function api(req, url, server, p) {
    const M = req.method;
    if (p === "config") {
      const s = settings();
      return json({
        mode: "platform", demo, demoAccounts: demo ? demoList : [], name: BRAND.name, appUrl,
        auth: { ...auth.publicConf(), first: false }, install: s.jurisdiction, regions: Object.keys(REGIONS),
        plans: plans().filter((x) => x.public && !x.archived).map(publicPlan), landing: content("landing", {}),
        seller: { name: s.seller.name, legalName: s.seller.legalName, address: s.seller.address, email: s.seller.email, taxId: s.seller.taxId },
        legal: legalCurrent().map((d) => ({ id: d.id, kind: d.kind, scope: d.scope, version: d.version, title: d.title, publishedAt: d.published_at })),
        providers: PROVIDERS.filter((x) => ledger()?.enabled().has(x)),
      });
    }
    if (p === "whatsnew") return json(content("whatsnew", null) ?? []);
    if (p === "plans") return json({ items: plans().filter((x) => x.public && !x.archived).map(publicPlan) });
    const lm = p.match(/^legal\/(\w+)$/);
    if (lm && M === "GET") {
      const d = db.query("SELECT * FROM legal WHERE id = ?").get(lm[1]) ?? legalCurrent().find((x) => x.kind === lm[1] && x.scope === (url.searchParams.get("scope") || "base"));
      return d ? json({ id: d.id, kind: d.kind, scope: d.scope, version: d.version, title: d.title, body: renderLegal(d.body, legalVars()), publishedAt: d.published_at }) : fail(404, "err.notFound");
    }
    if (p === "telegram/webhook" && M === "POST") return telegram.webhook(req);

    if (M !== "GET" && !(req.headers.get("content-type") ?? "").match(/application\/json|multipart\/form-data/)) return fail(415, "err.contentType");
    const origin = req.headers.get("origin");
    if (M !== "GET" && origin && origin !== url.origin && origin !== appUrl) return fail(403, "err.origin");

    // The first owner of the platform.
    if (p === "auth/setup") {
      const b = M === "GET" ? { token: url.searchParams.get("t") } : await body(req);
      const row = db.query("SELECT * FROM tokens WHERE id = ? AND kind = 'setup'").get(hashToken(String(b.token ?? "")));
      if (!row || row.used_at || row.expires_at < now()) return fail(400, "err.linkExpired");
      if (M === "GET") return json({ ok: true });
      const r = await auth.addAccount({ login: b.login, name: b.name, email: b.email, password: b.password, kind: "team" }, { id: null, name: "setup", lang: b.lang });
      if (r instanceof Response) return r;
      makeTeam(r.user.id, "owner");
      db.query("UPDATE tokens SET used_at = ? WHERE id = ?").run(now(), row.id);
      return json({ ok: true, login: r.user.login });
    }
    // Sign-up of a client: the country (it decides the region, the currency and the documents) and the documents.
    if (p === "auth/signup" && M === "POST") {
      const b = await req.clone().json().catch(() => ({}));
      const region = regionOf(b.country);
      if (!region) return fail(400, "err.region");
      if (!b.accept) return fail(400, "err.acceptTerms");
      const res = await auth.routes(req, url, p, M, server);
      if (res.status === 200) {
        const u = auth.userBy.login(String(b.login ?? "").trim().toLowerCase());
        if (u) {
          db.query("UPDATE accounts SET country = ?, region = ?, kind = ?, legal_name = ? WHERE id = ?").run(String(b.country).toUpperCase(), region, b.company ? "company" : "person", b.company ? String(b.company).slice(0, 160) : null, u.id);
          accept(req, u.id, toAccept(u.id).map((d) => d.id));
        }
      }
      return res;
    }
    const pre = await auth.routes(req, url, p, M, server);
    if (pre) return pre;
    const s = auth.session(req);
    if (p.startsWith("support/")) {
      const isSupport = !!(s && (may(s, "support")));
      return (await support.routes(req, p, M, { s, admin: isSupport, user: s ? { id: s.id, name: s.name, email: s.email, lang: s.lang } : null })) ?? fail(404, "err.notFound");
    }
    if (p === "auth/signout" && M === "POST") {
      if (s) db.query("DELETE FROM sessions WHERE token = ?").run(s.token);
      return json({ ok: true }, 200, { "Set-Cookie": auth.cookie("", 0) });
    }
    if (!s) return fail(401, "err.auth");
    const own = await auth.sessionRoutes(req, p, M, s);
    if (own) return own;
    db.query("UPDATE users SET last_seen = ? WHERE id = ?").run(now(), s.id);
    const role = roleOf(s);

    if (p === "auth/me") {
      const acc = accountOf(s.id);
      const gates = [...auth.gates(s)];
      if (!role && toAccept(s.id).length) gates.push("terms");
      return json({
        user: { id: s.id, kind: s.kind, role, login: s.login ?? "root", name: s.name, email: s.email, lang: s.lang, verified: !!s.email_verified_at, twofa: auth.methodOf(s), hasPassword: !!s.pass, root: s.kind === "root", perms: [], sites: [] },
        account: acc ? { kind: acc.kind, legalName: acc.legal_name, taxId: acc.tax_id, vatId: acc.vat_id, country: acc.country, address: acc.address, region: acc.region, defaultMethod: acc.default_method } : null,
        session: { method: s.method, strong: !!s.strong }, emailMode: auth.conf().emailMode, gates, need2fa: false, pending: false, name: BRAND.name,
        toAccept: toAccept(s.id).map((d) => ({ id: d.id, kind: d.kind, scope: d.scope, title: d.title, version: d.version })),
        rights: role ? RIGHTS[role] : [],
      });
    }
    if (p === "legal/accept" && M === "POST") { const b = await body(req); accept(req, s.id, toAccept(s.id).map((d) => d.id).filter((x) => !b.ids || b.ids.includes(x))); return json({ ok: true }); }
    if (p.startsWith("admin/")) return may(s, "settings") ? admin(req, p.slice(6), { id: s.id, name: s.name, lang: s.lang }) : fail(403, "err.forbidden");
    if (p.startsWith("console/")) return role ? consoleApi(req, url, p.slice(8), M, s) : fail(403, "err.forbidden");
    if (role) {
      // The team works in the console; its people have no organizations of their own.
      if (p === "orgs" && M === "GET") return json({ items: [] });
    }
    return clientApi(req, url, p, M, s);
  }

  // ---------- the client's own pages ----------
  async function clientApi(req, url, p, M, s) {
    const acc = accountOf(s.id);
    const mine = (oid) => { const o = orgRow(oid); return o && o.owner_id === s.id && o.status !== "deleted" ? o : null; };
    if (p === "account" && M === "GET") return json({ account: acc, methods: ledger().methods(s.id), providers: acc?.region ? providersFor(settings().jurisdiction, { region: acc.region, kind: acc.kind, vatId: acc.vat_id }, ledger().enabled()) : [] });
    if (p === "account" && M === "PUT") {
      const b = await body(req);
      const country = b.country ? String(b.country).toUpperCase() : acc?.country;
      const region = regionOf(country);
      if (!region) return fail(400, "err.region");
      const has = db.query("SELECT 1 FROM orgs WHERE owner_id = ? AND status != 'deleted' LIMIT 1").get(s.id);
      if (has && acc?.region && region !== acc.region) return fail(400, "err.regionFixed");
      db.query("UPDATE accounts SET kind = ?, legal_name = ?, tax_id = ?, vat_id = ?, country = ?, address = ?, region = ? WHERE id = ?")
        .run(b.kind === "company" ? "company" : "person", str(b.legalName, 160), str(b.taxId, 40), str(b.vatId, 40), country, str(b.address, 300), region, s.id);
      return json({ ok: true });
    }
    if (p === "orgs" && M === "GET") return json({ items: db.query("SELECT * FROM orgs WHERE owner_id = ? AND status != 'deleted' ORDER BY created_at").all(s.id).map((o) => orgView(o)) });
    if (p === "orgs" && M === "POST") {
      if (!s.email_verified_at && auth.conf().emailMode !== "off" && !demo) return fail(403, "err.verifyFirst");
      try { const o = await createOrg(s, await body(req)); return json(orgView(o)); }
      catch (e) { if (e.status) return fail(e.status, e.message); throw e; }
    }
    const mo = p.match(/^orgs\/(\w+)(?:\/(\w+))?$/);
    if (mo) {
      const o = mine(mo[1]);
      if (!o) return fail(404, "err.notFound");
      if (!mo[2] && M === "GET") return json({ ...orgView(o), invoices: ledger().invoices({ orgId: o.id }), plans: plans().filter((x) => x.public && !x.archived).map(publicPlan), providers: ledger().providersForOrg(o) });
      if (mo[2] === "open" && M === "GET") return redirect(bridgeUrl(o, s, "owner"));
      if (!mo[2] && M === "PATCH") {
        const b = await body(req);
        if (b.name) db.query("UPDATE orgs SET name = ? WHERE id = ?").run(String(b.name).trim().slice(0, 120), o.id);
        if ("slug" in b) {
          const slug = String(b.slug ?? "").trim().toLowerCase();
          if (slug) {
            if (o.status !== "active") return fail(400, "err.slugActive");
            if (!SLUG_RE.test(slug) || RESERVED.has(slug)) return fail(400, "err.slug");
            const other = db.query("SELECT id, status, slug_until FROM orgs WHERE slug = ? AND id != ?").get(slug, o.id);
            if (other && (other.status === "active" || (other.slug_until && other.slug_until > now()))) return fail(400, "err.slugTaken");
            if (other) db.query("UPDATE orgs SET slug = NULL, slug_until = NULL WHERE id = ?").run(other.id);
            db.query("UPDATE orgs SET slug = ?, slug_until = NULL WHERE id = ?").run(slug, o.id);
          } else db.query("UPDATE orgs SET slug = NULL, slug_until = NULL WHERE id = ?").run(o.id);
        }
        if ("payMethod" in b) {
          if (b.payMethod && !ledger().methods(s.id).some((x) => x.id === b.payMethod)) return fail(400, "err.method");
          db.query("UPDATE orgs SET pay_method = ? WHERE id = ?").run(b.payMethod || null, o.id);
        }
        if (b.billing) db.query("UPDATE orgs SET billing = ? WHERE id = ?").run(JSON.stringify(billingDoc(b.billing)), o.id);
        if ("cancelAtEnd" in b) db.query("UPDATE orgs SET cancel_at_end = ? WHERE id = ?").run(b.cancelAtEnd ? 1 : 0, o.id);
        if (b.plan || b.period) {
          const plan = b.plan ? planBy(b.plan) : planBy(o.plan);
          if (!plan || (!plan.public && plan.id !== o.plan) || plan.archived) return fail(400, "err.plan");
          db.query("UPDATE orgs SET plan = ?, period = ? WHERE id = ?").run(plan.id, b.period === "y" ? "y" : b.period === "m" ? "m" : o.period, o.id);
          await pushEnt(o.id);
        }
        return json(orgView(orgRow(o.id)));
      }
      if (mo[2] === "pay" && M === "POST") {
        const b = await body(req);
        try { return json(await ledger().payNow(orgRow(o.id), { provider: b.provider, methodId: b.methodId, returnTo: b.returnTo })); }
        catch (e) { if (e.status) return fail(e.status, e.message, e.params); throw e; }
      }
    }
    if (p === "invoices" && M === "GET") return json({ items: ledger().invoices({ accountId: s.id }) });
    const mi = p.match(/^invoices\/(\w+)(?:\/(pay))?$/);
    if (mi) {
      const inv = ledger().invoice(mi[1]);
      if (!inv || inv.accountId !== s.id) return fail(404, "err.notFound");
      if (!mi[2] && M === "GET") return json({ ...inv, payout: settings().payouts[inv.currency] ?? null, providers: ledger().providersForOrg(orgRow(inv.orgId)) });
      if (mi[2] === "pay" && M === "POST") {
        const b = await body(req);
        try { return json(await ledger().checkout(inv.id, { provider: b.provider, methodId: b.methodId, returnTo: b.returnTo })); }
        catch (e) { if (e.status) return fail(e.status, e.message, e.params); throw e; }
      }
    }
    const mm = p.match(/^methods\/(\w+)$/);
    if (mm && M === "DELETE") { ledger().dropMethod(s.id, mm[1]); return json({ ok: true }); }
    if (mm && M === "PUT") {
      if (!ledger().methods(s.id).some((x) => x.id === mm[1])) return fail(404, "err.notFound");
      db.query("UPDATE accounts SET default_method = ? WHERE id = ?").run(mm[1], s.id);
      return json({ ok: true });
    }
    return fail(404, "err.notFound");
  }

  // ---------- the console of the team ----------
  async function consoleApi(req, url, p, M, s) {
    const need = (r) => { if (!may(s, r)) throw Object.assign(new Error("err.forbidden"), { status: 403 }); };
    const q = url.searchParams;
    try {
      if (p === "stats") return json(stats());
      if (p === "orgs" && M === "GET") {
        let rows = db.query("SELECT * FROM orgs ORDER BY created_at DESC").all();
        if (q.get("status")) rows = rows.filter((o) => o.status === q.get("status"));
        if (q.get("region")) rows = rows.filter((o) => o.region === q.get("region"));
        if (q.get("q")) { const t = q.get("q").toLowerCase(); rows = rows.filter((o) => `${o.n} ${o.name} ${o.slug ?? ""}`.toLowerCase().includes(t) || (db.query("SELECT name, email, login FROM users WHERE id = ?").get(o.owner_id) ? JSON.stringify(db.query("SELECT name, email, login FROM users WHERE id = ?").get(o.owner_id)).toLowerCase().includes(t) : false)); }
        return json({ items: rows.map((o) => orgView(o, { team: true })) });
      }
      const mo = p.match(/^orgs\/(\w+)(?:\/(\w+))?$/);
      if (mo) {
        const o = orgRow(mo[1]);
        if (!o) return fail(404, "err.notFound");
        if (!mo[2] && M === "GET") return json({ ...orgView(o, { team: true }), invoices: ledger().invoices({ orgId: o.id }), log: db.query("SELECT * FROM staff_log WHERE target = ? ORDER BY id DESC LIMIT 50").all(o.id) });
        if (!mo[2] && M === "PATCH") {
          const b = await body(req);
          if (b.overrides !== undefined || b.plan || b.period || b.trialUntil !== undefined || b.periodEnd !== undefined) need("billing");
          if (b.overrides !== undefined) db.query("UPDATE orgs SET overrides = ? WHERE id = ?").run(JSON.stringify(overridesDoc(b.overrides)), o.id);
          if (b.plan) { if (!planBy(b.plan)) return fail(400, "err.plan"); db.query("UPDATE orgs SET plan = ? WHERE id = ?").run(b.plan, o.id); }
          if (b.period) db.query("UPDATE orgs SET period = ? WHERE id = ?").run(b.period === "y" ? "y" : "m", o.id);
          if (b.trialUntil !== undefined) db.query("UPDATE orgs SET trial_until = ? WHERE id = ?").run(Number(b.trialUntil) || null, o.id);
          if (b.periodEnd !== undefined) db.query("UPDATE orgs SET period_end = ? WHERE id = ?").run(Number(b.periodEnd) || null, o.id);
          if (b.name) db.query("UPDATE orgs SET name = ? WHERE id = ?").run(String(b.name).slice(0, 120), o.id);
          if (b.status && b.status !== o.status) { need("orgs"); if (!["trial", "active", "past_due", "readonly", "suspended"].includes(b.status)) return fail(400, "err.status"); await setStatus(o.id, b.status); }
          log(s, "org.update", o.id, b);
          await pushEnt(o.id);
          return json(orgView(orgRow(o.id), { team: true }));
        }
        if (mo[2] === "support" && M === "GET") {
          need("support");
          await refreshOne(o);
          const fresh = orgRow(o.id);
          if (!fresh.support_until || fresh.support_until < now()) return fail(403, "err.supportClosed");
          log(s, "org.support", o.id);
          return redirect(bridgeUrl(fresh, s, "support"));
        }
        if (mo[2] === "usage" && M === "POST") { await refreshOne(o); return json(orgView(orgRow(o.id), { team: true })); }
        if (mo[2] === "move" && M === "POST") {
          need("cells");
          const b = await body(req);
          const to = cells.all.get(b.cell);
          if (!to || to.id === o.cell) return fail(400, "err.cell");
          const from = cellOf(o);
          const tar = await from.export(o.id);
          await to.import(o.id, o.n, tar);
          db.query("UPDATE orgs SET cell = ? WHERE id = ?").run(to.id, o.id);
          await pushEnt(o.id);
          await from.drop({ id: o.id });
          log(s, "org.move", o.id, { from: from.id, to: to.id });
          return json(orgView(orgRow(o.id), { team: true }));
        }
        if (mo[2] === "export" && M === "GET") { need("orgs"); log(s, "org.export", o.id); return new Response(await cellOf(o).export(o.id), { headers: { "Content-Type": "application/x-tar", "Content-Disposition": `attachment; filename="org-${o.n}.tar"` } }); }
        if (mo[2] === "delete" && M === "POST") {
          need("orgs");
          if (roleOf(s) !== "owner") return fail(403, "err.forbidden");
          await cellOf(o).drop({ id: o.id });
          db.query("UPDATE orgs SET status = 'deleted', deleted_at = ?, slug = NULL WHERE id = ?").run(now(), o.id);
          log(s, "org.delete", o.id);
          return json({ ok: true });
        }
      }
      if (p === "accounts" && M === "GET") {
        const rows = db.query("SELECT u.id, u.login, u.name, u.email, u.email_verified_at, u.created_at, u.last_seen, u.disabled, a.* FROM users u JOIN accounts a ON a.id = u.id ORDER BY u.created_at DESC").all();
        const t = (q.get("q") ?? "").toLowerCase();
        return json({ items: rows.filter((r) => !t || `${r.login} ${r.name} ${r.email} ${r.legal_name ?? ""}`.toLowerCase().includes(t)).map((r) => ({ ...accView(r), orgs: db.query("SELECT count(*) n FROM orgs WHERE owner_id = ? AND status != 'deleted'").get(r.id).n })) });
      }
      const ma = p.match(/^accounts\/(\w+)$/);
      if (ma) {
        const r = db.query("SELECT u.id, u.login, u.name, u.email, u.email_verified_at, u.created_at, u.last_seen, u.disabled, a.* FROM users u JOIN accounts a ON a.id = u.id WHERE u.id = ?").get(ma[1]);
        if (!r) return fail(404, "err.notFound");
        if (M === "GET") return json({ ...accView(r), overrides: jsonOf(r.overrides, {}), orgs: db.query("SELECT * FROM orgs WHERE owner_id = ? ORDER BY created_at").all(r.id).map((o) => orgView(o, { team: true })), invoices: ledger().invoices({ accountId: r.id }), methods: ledger().methods(r.id) });
        if (M === "PATCH") {
          const b = await body(req);
          if (b.overrides !== undefined) { need("billing"); db.query("UPDATE accounts SET overrides = ? WHERE id = ?").run(JSON.stringify(overridesDoc(b.overrides)), r.id); for (const o of db.query("SELECT id FROM orgs WHERE owner_id = ?").all(r.id)) await pushEnt(o.id); }
          if (b.note !== undefined) db.query("UPDATE accounts SET note = ? WHERE id = ?").run(str(b.note, 1000), r.id);
          if (b.disabled !== undefined) { need("accounts"); db.query("UPDATE users SET disabled = ? WHERE id = ?").run(b.disabled ? 1 : 0, r.id); if (b.disabled) db.query("DELETE FROM sessions WHERE user_id = ?").run(r.id); }
          log(s, "account.update", r.id, b);
          return json({ ok: true });
        }
      }
      if (p === "plans" && M === "GET") return json({ items: plans() });
      if (p === "plans" && M === "POST") {
        need("plans");
        const d = planDoc(await body(req));
        if (planBy(d.id)) return fail(400, "err.planId");
        db.query("INSERT INTO plans(id, sort, data) VALUES (?, ?, ?)").run(d.id, d.sort, JSON.stringify(d));
        log(s, "plan.create", d.id);
        return json(d);
      }
      const mp = p.match(/^plans\/([\w-]+)$/);
      if (mp && M === "PUT") {
        need("plans");
        const old = planBy(mp[1]);
        if (!old) return fail(404, "err.notFound");
        const d = planDoc({ ...(await body(req)), id: old.id }, old);
        db.query("UPDATE plans SET sort = ?, data = ? WHERE id = ?").run(d.sort, JSON.stringify(d), d.id);
        log(s, "plan.update", d.id);
        for (const o of db.query("SELECT id FROM orgs WHERE plan = ? AND status != 'deleted'").all(d.id)) await pushEnt(o.id);
        return json(d);
      }
      if (p.startsWith("billing/")) { need(M === "GET" ? "read" : "billing"); return ledger().consoleApi(req, url, p.slice(8), M, s, log); }
      if (p === "cells" && M === "GET") return json({ items: await cells.list() });
      if (p === "cells" && M === "POST") { need("cells"); const b = await body(req); const c = cells.add(b); log(s, "cell.add", c.id); return json(c); }
      if (p === "content" && M === "GET") return json({ landing: content("landing", {}), whatsnew: content("whatsnew", null) });
      if (p === "content" && M === "PUT") {
        need("content");
        const b = await body(req);
        if (b.landing) setContent("landing", landingDoc(b.landing));
        if (b.whatsnew) setContent("whatsnew", whatsnewDoc(b.whatsnew));
        log(s, "content.update", null, { keys: Object.keys(b) });
        return json({ ok: true });
      }
      if (p === "legal" && M === "GET") return json({ items: db.query("SELECT id, kind, scope, version, lang, title, published_at, by FROM legal ORDER BY kind, scope, version DESC").all(), current: legalCurrent().map((d) => d.id) });
      if (p === "legal/raw" && M === "GET") {
        const d = legalCurrent().find((x) => x.kind === q.get("kind") && x.scope === (q.get("scope") || "base"));
        return d ? json({ id: d.id, kind: d.kind, scope: d.scope, version: d.version, title: d.title, body: d.body }) : fail(404, "err.notFound");
      }
      if (p === "legal" && M === "POST") {
        need("legal");
        const b = await body(req);
        if (!["terms", "privacy", "dpa"].includes(b.kind) || !["base", "eu", "us"].includes(b.scope ?? "base")) return fail(400, "err.legal");
        const v = (db.query("SELECT max(version) v FROM legal WHERE kind = ? AND scope = ?").get(b.kind, b.scope ?? "base").v ?? 0) + 1;
        const id = newId();
        db.query("INSERT INTO legal(id, kind, scope, version, lang, title, body, published_at, by) VALUES (?, ?, ?, ?, 'en', ?, ?, ?, ?)").run(id, b.kind, b.scope ?? "base", v, str(b.title, 200) || b.kind, String(b.body ?? "").slice(0, 200000), now(), s.name);
        log(s, "legal.publish", id, { kind: b.kind, scope: b.scope, version: v });
        return json({ id, version: v });
      }
      if (p === "team" && M === "GET") return json({ items: db.query("SELECT u.id, u.login, u.name, u.email, u.last_seen, u.disabled, u.twofa, t.role FROM team t JOIN users u ON u.id = t.id ORDER BY u.created_at").all(), roles: ROLES });
      if (p === "team" && M === "POST") {
        need("team");
        const b = await body(req);
        if (!ROLES.includes(b.role)) return fail(400, "err.role");
        const login = String(b.login ?? "").trim().toLowerCase();
        const probe = auth.userBy.login(login);
        if (probe) return fail(400, "err.loginTaken", { login });
        const r = await auth.addAccount({ ...b, kind: "team", sendInvite: !!b.email }, { id: s.kind === "root" ? null : s.id, name: s.name, lang: s.lang });
        if (r instanceof Response) return r;
        makeTeam(r.user.id, b.role);
        log(s, "team.add", r.user.id, { role: b.role });
        return json({ id: r.user.id, inviteUrl: r.inviteUrl });
      }
      const mt = p.match(/^team\/(\w+)$/);
      if (mt && (M === "PATCH" || M === "DELETE")) {
        need("team");
        if (mt[1] === s.id) return fail(400, "err.self");
        if (M === "DELETE") { db.query("DELETE FROM users WHERE id = ?").run(mt[1]); log(s, "team.remove", mt[1]); return json({ ok: true }); }
        const b = await body(req);
        if (b.role && ROLES.includes(b.role)) db.query("UPDATE team SET role = ? WHERE id = ?").run(b.role, mt[1]);
        if (b.disabled !== undefined) { db.query("UPDATE users SET disabled = ? WHERE id = ?").run(b.disabled ? 1 : 0, mt[1]); if (b.disabled) db.query("DELETE FROM sessions WHERE user_id = ?").run(mt[1]); }
        log(s, "team.update", mt[1], b);
        return json({ ok: true });
      }
      if (p === "settings" && M === "GET") return json({ ...settings(), installs: Object.keys(INSTALLS), billing: ledger().providerConf(true) });
      if (p === "settings" && M === "PUT") {
        need("settings");
        const b = await body(req);
        const cur = settings();
        if (b.jurisdiction && INSTALLS[b.jurisdiction]) cur.jurisdiction = b.jurisdiction;
        if (b.invoicePrefix) cur.invoicePrefix = String(b.invoicePrefix).replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6) || "KT";
        for (const k of ["graceDays", "readonlyDays", "suspendDays", "slugHoldDays"]) if (b[k] !== undefined) cur[k] = Math.min(365, Math.max(0, Math.round(Number(b[k]) || 0)));
        if (b.seller) cur.seller = { ...cur.seller, ...Object.fromEntries(Object.entries(b.seller).map(([k, v]) => [k, k === "vat" ? !!v : str(v, 300)])) };
        if (b.payouts) for (const c of Object.keys(DEFAULT_SETTINGS.payouts)) if (b.payouts[c]) cur.payouts[c] = Object.fromEntries(Object.keys(DEFAULT_SETTINGS.payouts[c]).map((k) => [k, str(b.payouts[c][k], 120)]));
        config.set("platform", cur);
        if (b.billing) ledger().setProviderConf(b.billing);
        log(s, "settings.update", null, { keys: Object.keys(b) });
        return json({ ok: true });
      }
      if (p === "log" && M === "GET") return json({ items: db.query("SELECT * FROM staff_log ORDER BY id DESC LIMIT 300").all() });
      // The hourly jobs right now: statuses by dates, invoices and charges of renewals, counts of usage.
      if (p === "jobs" && M === "POST") {
        need("billing");
        await lifecycle();
        await ledger().renewals();
        await lifecycle();
        await refreshUsage();
        log(s, "jobs.run");
        return json({ ok: true });
      }
      return fail(404, "err.notFound");
    } catch (e) {
      if (e.status) return fail(e.status, e.message, e.params);
      if (String(e.message).startsWith("err.")) return fail(400, e.message);
      throw e;
    }
  }
  async function refreshOne(o) {
    try {
      const u = await cellOf(o).usage({ id: o.id });
      db.query("UPDATE orgs SET usage = ?, usage_at = ?, support_until = ? WHERE id = ?").run(JSON.stringify(u.usage), now(), u.supportUntil || null, o.id);
    } catch (e) { console.error("usage", o.id, e.message); }
  }
  const accView = (r) => ({ id: r.id, login: r.login, name: r.name, email: r.email, verified: !!r.email_verified_at, createdAt: r.created_at, lastSeen: r.last_seen, disabled: !!r.disabled, kind: r.kind, legalName: r.legal_name, taxId: r.tax_id, vatId: r.vat_id, country: r.country, address: r.address, region: r.region, note: r.note });

  function stats() {
    const by = (sql, ...a) => db.query(sql).all(...a);
    const status = Object.fromEntries(by("SELECT status, count(*) n FROM orgs GROUP BY status").map((r) => [r.status, r.n]));
    const region = Object.fromEntries(by("SELECT region, count(*) n FROM orgs WHERE status != 'deleted' GROUP BY region").map((r) => [r.region, r.n]));
    const mrr = {};
    for (const o of by("SELECT * FROM orgs WHERE status IN ('active', 'past_due')")) {
      const v = orgView(o);
      if (v.price) mrr[o.currency] = (mrr[o.currency] ?? 0) + (o.period === "y" ? Math.round(v.price / 12) : v.price);
    }
    const trials = by("SELECT count(*) n FROM orgs WHERE created_at > ?", now() - 90 * DAY)[0].n;
    const converted = by("SELECT count(DISTINCT org_id) n FROM invoices WHERE status = 'paid' AND org_id IN (SELECT id FROM orgs WHERE created_at > ?)", now() - 90 * DAY)[0].n;
    return {
      accounts: by("SELECT count(*) n FROM accounts")[0].n, orgs: status, regions: region, mrr,
      conversion90: trials ? Math.round((converted / trials) * 100) : null, newOrgs30: by("SELECT count(*) n FROM orgs WHERE created_at > ?", now() - 30 * DAY)[0].n,
      revenue30: Object.fromEntries(by("SELECT currency, sum(amount) a FROM payments WHERE status = 'paid' AND at > ? GROUP BY currency", now() - 30 * DAY).map((r) => [r.currency, r.a])),
      open: ledger().openTotals(), support: by("SELECT count(*) n FROM support_threads WHERE status != 'closed'")[0].n,
      recent: by("SELECT * FROM orgs ORDER BY created_at DESC LIMIT 6").map((o) => orgView(o)),
    };
  }

  // ---------- the life of organizations (hourly) ----------
  /** Trials end, unpaid periods turn into grace, then read-only, then suspension; short names are freed. */
  async function lifecycle() {
    const s = settings();
    const t = now();
    for (const o of db.query("SELECT * FROM orgs WHERE status NOT IN ('deleted')").all()) {
      if (o.status === "trial" && o.trial_until && o.trial_until < t) await setStatus(o.id, "readonly");
      else if (o.status === "active" && o.period_end && o.period_end < t) {
        if (o.cancel_at_end) await setStatus(o.id, "readonly");
        else await setStatus(o.id, "past_due");
      } else if (o.status === "past_due" && o.period_end && o.period_end + s.graceDays * DAY < t) await setStatus(o.id, "readonly");
      else if (o.status === "readonly" && o.status_at + s.readonlyDays * DAY < t) await setStatus(o.id, "suspended");
      if (o.slug && o.slug_until && o.slug_until < t && o.status !== "active") db.query("UPDATE orgs SET slug = NULL, slug_until = NULL WHERE id = ?").run(o.id);
    }
  }

  /** A payment of an invoice came in: the organization becomes (or stays) active for the paid period. */
  async function paid(inv) {
    const o = orgRow(inv.orgId);
    if (!o) return;
    db.query("UPDATE orgs SET period_start = ?, period_end = ?, cancel_at_end = 0 WHERE id = ?").run(inv.periodStart, inv.periodEnd, o.id);
    await setStatus(o.id, "active");
  }

  return {
    api, auth, admin, support, settings, plans, planBy, orgRow, orgByN, orgView, entOf, pushEnt, setStatus, lifecycle, refreshUsage, paid,
    accountOf, createOrg, bridgeUrl, ownerSetup, content, setContent, legalCurrent, roleOf, makeTeam,
    useLedger(l) { theLedger = l; },
    setDemoAccounts(list) { demoList = list; },
  };
}

const str = (v, max) => (v === undefined || v === null ? null : String(v).trim().slice(0, max) || null);
function billingDoc(b) {
  if (!b || !b.kind) return {};
  return { kind: b.kind === "company" ? "company" : "person", legalName: str(b.legalName, 160), taxId: str(b.taxId, 40), vatId: str(b.vatId, 40), address: str(b.address, 300) };
}
function landingDoc(b) {
  const l10n = (v) => Object.fromEntries(["en", "ru", "ka"].map((l) => [l, String(v?.[l] ?? "").slice(0, 600)]));
  return { title: l10n(b.title), lead: l10n(b.lead), announce: l10n(b.announce) };
}
function whatsnewDoc(list) {
  if (!Array.isArray(list)) return [];
  const l10n = (v) => Object.fromEntries(["en", "ru", "ka"].map((l) => [l, String(v?.[l] ?? "").slice(0, 1000)]));
  return list.slice(0, 50).map((x) => ({ date: String(x.date ?? "").slice(0, 10), title: l10n(x.title), text: l10n(x.text) })).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date)).sort((a, b) => b.date.localeCompare(a.date));
}
