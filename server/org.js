// One organization: its own SQLite file with the books, its accounts (sign-in by login, an optional second factor
// by e-mail or an authenticator app), photos, API tokens and webhooks. The platform runs many of them in a cell;
// what the plan allows comes from the center as "entitlements" and is checked here after every write.
import { join } from "node:path";
import { mkdirSync, statSync } from "node:fs";
import { openDb, makeStores, makeConfig } from "./db.js";
import { makeFiles } from "./files.js";
import { letter } from "./mail/texts.js";
import { makeAuth } from "./auth.js";
import { makeAdmin } from "./admin.js";
import { makeNotifier } from "./notify.js";
import { checkRecords } from "./netcheck.js";
import { makeIntegrations } from "./integrations.js";
import { json, fail, body, newId, redirect } from "./http.js";
import { hashToken, randomToken, verifySigned } from "./secrets.js";
import { handle, Fail, settingsOf, sweep } from "../shared/core.js";
import { initInstance } from "../shared/instance.js";
import { NOTICE_KINDS } from "../shared/notices.js";
import { PRESETS } from "../shared/presets.js";
import { WRITABLE, grownOver } from "../shared/plans.js";
import { BRAND } from "../shared/brand.js";

const DAY = 86400e3;
/** Organizations have no Telegram bot of their own: the platform's bot serves the platform's support. */
const NO_TELEGRAM = { ready: () => false, conf: () => ({}), publicConf: () => ({ on: false }), on: {}, send: async () => false, link: () => null };
/** Books paths behind a feature of the plan. */
const FEATURE_PATHS = [[/^(requests|contractors)(\/|$)/, "requests"], [/^assets(\/|$)/, "it"], [/^import\/units/, "import"], [/^rooms\/\w+\/layout/, "floor"]];
/** Paths a read-only organization may still call with a write method. */
const READONLY_OK = new Set(["prefs", "notices/read"]);

/**
 * Opens an organization.
 *   id, n         its id and number (/o/<n>)
 *   dir           its folder in the cell
 *   origin        the public origin of the cell (https://iams.kimigae.tech)
 *   mail          the mail queue of the cell
 *   box           sealing of secrets (shared by the cells)
 *   cellSecret    the key the center signs bridge tokens with
 *   platformUrl   where the platform's pages (support, billing) are
 */
export function openOrg({ id, n, dir, origin, mail, box, cellSecret, platformUrl }) {
  mkdirSync(dir, { recursive: true });
  const base = `/o/${n}`;
  const appUrl = `${origin}${base}`;
  const db = openDb(join(dir, "iams.sqlite"));
  const stores = makeStores(db);
  const store = stores.main();
  const config = makeConfig(db);
  const files = makeFiles(db, join(dir, "files"));
  const telegram = NO_TELEGRAM;
  let lastActive = Date.now();

  const ent = () => config.get("entitlements", { status: "trial", limits: {}, features: {}, plan: null });
  const instanceName = () => store.get("settings", "main")?.company?.name || BRAND.name;
  const systemCtx = (now = Date.now()) => ({ user: { id: "system", name: "system", kind: "admin", sites: [] }, now, newId, out: { notices: [], events: [] } });

  const members = {
    async add({ id: uid, kind, login, email, name, template, pending, perms, sites, by }) {
      const ctx = systemCtx();
      if (by) { const m = store.get("members", by); if (m) ctx.user = { id: m.id, name: m.name, kind: m.kind, sites: [] }; }
      await store.tx(() => handle(store, ctx, "POST", "members", { id: uid, kind, login, email, name, template, pending, perms, sites }));
      deliver(ctx.out.notices);
    },
    patch(uid, fields) { const m = store.get("members", uid); if (m) store.put("members", { ...m, ...fields }); },
    name: instanceName,
  };
  const auth = makeAuth({ db, config, box, mail, telegram, appUrl, demo: false, rootDir: null, members, base, cookieName: "osid" });
  const notifier = makeNotifier({ db, store, mail, telegram, appUrl, instanceName });
  const deliver = (notices) => { if (notices?.length) void notifier(notices).catch((e) => console.error("notify", e)); };
  const admin = makeAdmin({ db, config, box, mail, auth, telegram, appUrl });
  const integrations = makeIntegrations({ db, store, box, call: (...a) => booksCall(...a), demo: false });

  function memberOf(s) {
    if (s.kind === "support") return { id: s.id, kind: "admin", name: s.name, login: "support", perms: [], sites: [], active: true, pending: false, support: true };
    return store.get("members", s.id);
  }

  // ---------- usage and limits ----------
  function usage() {
    const units = store.list("units").filter((u) => u.state !== "disposed").length;
    const one = (sql) => db.query(sql).get().n ?? 0;
    return {
      units, sites: store.list("sites").filter((s) => !s.archived).length,
      members: store.list("members").filter((m) => m.active !== false).length,
      storageMb: Math.round((one("SELECT coalesce(sum(size), 0) n FROM files") / 1048576) * 10) / 10,
      apiTokens: one("SELECT count(*) n FROM api_tokens WHERE revoked_at IS NULL"),
      webhooks: store.list("webhooks").length,
    };
  }
  function featureOf(path) {
    for (const [re, f] of FEATURE_PATHS) if (re.test(path)) return f;
    return null;
  }
  /** Can this request write: the status of the organization and the features of its plan. */
  function writeGate(path, M) {
    const e = ent();
    if (M === "GET") return null;
    if (!WRITABLE.has(e.status) && !READONLY_OK.has(path)) return fail(402, e.status === "suspended" ? "err.orgSuspended" : "err.orgReadonly");
    return null;
  }
  function featureGate(path) {
    const f = featureOf(path);
    if (f && ent().features?.[f] === false) return fail(402, "err.planFeature", { feature: f });
    return null;
  }

  // ---------- API ----------
  async function api(req, url, server, p) {
    lastActive = Date.now();
    const M = req.method;
    const e = ent();
    if (e.status === "deleted") return fail(410, "err.orgDeleted");

    if (p === "config") return json({
      demo: false, demoAccounts: [], org: { n, name: instanceName(), status: e.status }, platformUrl,
      presets: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, v.name])),
      auth: { ...auth.publicConf(), signup: false, first: false, oauth: [] }, name: instanceName(), appUrl,
    });
    if (p.startsWith("v1/")) {
      if (e.features?.api === false) return fail(402, "err.planFeature", { feature: "api" });
      return integrations.bearer(req, url);
    }
    if (M !== "GET" && !(req.headers.get("content-type") ?? "").match(/application\/json|multipart\/form-data/)) return fail(415, "err.contentType");
    const o = req.headers.get("origin");
    if (M !== "GET" && o && o !== origin) return fail(403, "err.origin");

    if (p === "auth/bridge" && M === "GET") return bridge(req, url);
    // Sign-up is the platform's business: an organization adds its people itself.
    if (p === "auth/signup") return fail(403, "err.signupClosed");
    const pre = await auth.routes(req, url, p, M, server);
    if (pre) return pre;

    const s = auth.session(req);
    const m = s ? memberOf(s) : null;
    const isAdmin = !!(m && m.kind === "admin" && m.active !== false && !m.pending);
    const user = s && m ? { id: s.id, kind: m.kind, login: s.login ?? "support", email: s.email, name: s.name, lang: s.lang, perms: m.perms ?? [], sites: m.sites ?? [] } : null;

    if (p === "auth/signout" && M === "POST") {
      if (s) db.query("DELETE FROM sessions WHERE token = ?").run(s.token);
      return json({ ok: true }, 200, { "Set-Cookie": auth.cookie("", 0) });
    }
    if (!s) return fail(401, "err.auth");
    if (s.kind === "support" && !supportOpen()) { db.query("DELETE FROM sessions WHERE user_id = ?").run(s.id); return fail(401, "err.supportClosed"); }
    const own = s.kind === "support" ? null : await auth.sessionRoutes(req, p, M, s);
    if (own) return own;
    if (!m || m.active === false) return fail(403, "err.noAccess");

    db.query("UPDATE users SET last_seen = ? WHERE id = ?").run(Date.now(), s.id);
    const settings = await settingsOf(store);
    const gates = s.kind === "support" ? [] : auth.gates(s);
    const need2fa = !!(settings.security?.require2fa && s.kind !== "support" && !s.strong);

    if (p === "auth/me") {
      return json({
        user: { ...user, verified: !!s.email_verified_at, twofa: auth.methodOf(s), hasPassword: !!s.pass, root: false, support: s.kind === "support", owner: !!m.owner, telegram: null },
        session: { method: s.method, strong: !!s.strong }, emailMode: auth.conf().emailMode,
        pending: !!m.pending, gates, need2fa, name: instanceName(),
        org: { n, status: e.status, plan: e.plan, planName: e.planName ?? null, trialEnds: e.trialEnds ?? null, periodEnd: e.periodEnd ?? null, limits: e.limits, features: e.features, usage: usage(), supportUntil: supportUntil() },
      });
    }
    // Administration of an organization: its sign-in rules, the sign-in log, what only the server knows about
    // accounts, and access of the platform's support.
    if (p.startsWith("admin/")) {
      if (!isAdmin) return fail(403, "err.forbidden", { perm: "settings" });
      const a = p.slice(6);
      if (a === "support" && M === "GET") return json({ until: supportUntil() });
      if (a === "support" && M === "PUT") {
        if (s.kind === "support") return fail(403, "err.forbidden");
        const b = await body(req);
        const days = Math.min(30, Math.max(0, Math.round(Number(b.days) || 0)));
        config.set("support", { until: days ? Date.now() + days * DAY : 0, by: user.name });
        if (!days) db.query("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE kind = 'support')").run();
        return json({ until: supportUntil() });
      }
      if (a === "config" || a === "authlog" || a === "auth" || a.startsWith("accounts")) return admin(req, a, user);
      return fail(404, "err.notFound");
    }
    if (p.startsWith("support/")) return fail(404, "err.notFound");
    const gate = writeGate(p.replace(/^books\//, "").split("?")[0], M);
    if (gate && (p.startsWith("books/") || p === "files" || p.startsWith("integrations/"))) return gate;
    if (p.startsWith("integrations/") && e.features?.api === false) return fail(402, "err.planFeature", { feature: "api" });
    if (M === "POST" && (p === "integrations/tokens" || p === "integrations/hooks")) {
      const key = p.endsWith("tokens") ? "apiTokens" : "webhooks";
      const lim = e.limits?.[key];
      if (lim !== null && lim !== undefined && usage()[key] >= lim) return fail(402, "err.planLimit", { limit: key });
    }
    const integ = await integrations.session(req, url, p, M, { user, admin: isAdmin });
    if (integ) return integ;

    const blocked = m.pending || gates.length || need2fa;
    if (p === "files" && M === "POST") {
      if (blocked) return fail(403, "err.notYet");
      const lim = e.limits?.storageMb;
      if (lim !== null && lim !== undefined && usage().storageMb >= lim) return fail(402, "err.planLimit", { limit: "storageMb" });
      const fd = await req.formData();
      try { return json(await files.save(fd.get("file"), newId)); }
      catch (err) { return fail(err.status ?? 500, err.code ?? "err.server"); }
    }
    if (p.startsWith("files/") && M === "GET") return files.serve(p.slice(6), url.searchParams.get("s"));

    if (p.startsWith("books/")) {
      if (blocked && !(p === "books/boot" && M === "GET") && !(p === "books/prefs" && M === "PUT")) return fail(403, m.pending ? "err.pending" : need2fa ? "err.need2fa" : "err.notYet");
      const fg = featureGate(p.slice(6));
      if (fg && M !== "GET") return fg;
      return booksCall(req, url, p.slice(6), M, { user, strong: !!s.strong || s.kind === "support" });
    }
    return fail(404, "err.notFound");
  }

  /** One call of the core of the books; a write that grows the organization beyond its plan is rolled back. */
  async function booksCall(req, url, rest, M, { user, strong }) {
    const b = M === "GET" ? {} : await body(req);
    const ctx = { user: { id: user.id, name: user.name, kind: user.kind, perms: user.perms, sites: user.sites }, now: Date.now(), newId, out: { notices: [], events: [] }, seal: box.seal, open: box.open };
    const settings = await settingsOf(store);
    const path = rest.split("?")[0];

    if (path === "settings" && M === "PUT" && b.security?.require2fa && !settings.security?.require2fa && !strong) return fail(400, "err.need2faFirst");
    if (path === "members" && M === "POST") {
      if (user.kind !== "admin") return fail(403, "err.forbidden", { perm: "users" });
      const lim = ent().limits?.members;
      if (lim !== null && lim !== undefined && usage().members >= lim) return fail(402, "err.planLimit", { limit: "members" });
      const r = await auth.addAccount(b, user);
      if (r instanceof Response) return r;
      return json({ ...store.get("members", r.user.id), inviteUrl: r.inviteUrl });
    }
    const mm = path.match(/^members\/(\w+)$/);
    const before = mm ? store.get("members", mm[1]) : null;
    if (before?.owner && (M === "DELETE" || (M === "PATCH" && (b.kind === "staff" || b.active === false)))) return fail(400, "err.ownerFixed");
    try {
      const limits = ent().limits ?? {};
      const was = M === "GET" ? null : usage();
      const r = M === "GET" ? await handle(store, ctx, M, rest + url.search, b) : await store.tx(async () => {
        const out = await handle(store, ctx, M, rest + url.search, b);
        if (was) {
          const over = grownOver(limits, was, usage());
          if (over.length) throw new Fail(402, "err.planLimit", { limit: over[0] });
        }
        return out;
      });
      if (mm && before) syncAccount(before, M === "DELETE" ? null : store.get("members", mm[1]));
      deliver(ctx.out.notices);
      if (ctx.out.events.length) void Promise.resolve(integrations.afterWrite(ctx.out)).catch((err) => console.error("hook", err));
      return json(r);
    } catch (err) {
      if (err instanceof Fail) return fail(err.status, err.code, err.params);
      console.error(err);
      return fail(500, "err.server");
    }
  }

  function syncAccount(before, after) {
    const uid = before.id;
    if (!after) { db.query("DELETE FROM users WHERE id = ?").run(uid); return; }
    db.query("UPDATE users SET kind = ?, disabled = ? WHERE id = ? AND kind NOT IN ('root', 'support')").run(after.kind, after.active === false ? 1 : 0, uid);
    if (after.active === false) db.query("DELETE FROM sessions WHERE user_id = ?").run(uid);
    if (before.pending && !after.pending) {
      const u = auth.userBy.id(uid);
      if (u?.email) mail.enqueue("approved", u.email, letter("approved", u.lang, { login: u.login }, `${appUrl}/#/`));
    }
  }

  // ---------- the bridge from the platform ----------
  const supportUntil = () => config.get("support", { until: 0 }).until || 0;
  const supportOpen = () => supportUntil() > Date.now();

  /**
   * GET auth/bridge?t=… — the platform sends its client (the owner) or its support here with a token signed by
   * the cell's key. The owner gets the administrator account with the id of the client's account; support gets
   * a session that ends with the access the organization gave.
   */
  async function bridge(req, url) {
    const claims = verifySigned(cellSecret, url.searchParams.get("t"));
    if (!claims || claims.o !== id || claims.exp < Date.now()) return redirect(`${base}/#/signin?bridge=expired`);
    const nonce = hashToken(`bridge:${claims.nonce}`);
    if (db.query("SELECT 1 FROM tokens WHERE id = ?").get(nonce)) return redirect(`${base}/#/signin?bridge=expired`);
    db.query("INSERT INTO tokens(id, kind, user_id, data, created_at, expires_at, used_at) VALUES (?, 'bridge', ?, '{}', ?, ?, ?)").run(nonce, claims.a, Date.now(), Date.now() + DAY, Date.now());
    let uid = claims.a, method = "platform", ttl = 30 * DAY;
    if (claims.r === "support") {
      if (!supportOpen()) return redirect(`${base}/#/signin?bridge=support`);
      uid = `sup_${claims.a}`.slice(0, 40);
      db.query("INSERT INTO users(id, kind, login, name, created_at) VALUES (?, 'support', NULL, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, disabled = 0").run(uid, `${claims.name} (${BRAND.operator?.name ?? "support"})`, Date.now());
      method = "support";
      ttl = Math.min(8 * 3600e3, supportUntil() - Date.now());
    } else {
      if (!auth.userBy.id(uid)) await ensureOwner(claims);
    }
    const token = randomToken(32);
    db.query("INSERT INTO sessions(token, user_id, created_at, expires_at, method, strong, ip, ua, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(hashToken(token), uid, Date.now(), Date.now() + ttl, method, claims.strong ? 1 : 0, null, req.headers.get("user-agent")?.slice(0, 200) ?? null, Date.now());
    auth.log(req, uid, claims.login ?? claims.name, `signin:${method}`);
    return redirect(`${base}/#/`, { "Set-Cookie": auth.cookie(token, Math.round(ttl / 1000)) });
  }

  /** The owner's account in the books: an administrator nobody can remove, with a login made of the client's. */
  async function ensureOwner(o) {
    let login = String(o.login ?? "owner").toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 30) || "owner";
    for (let i = 2; auth.userBy.login(login); i++) login = `${login.replace(/-\d+$/, "")}-${i}`;
    const email = o.email && !auth.userBy.email(o.email) ? o.email : null;
    db.query("INSERT INTO users(id, kind, login, email, name, lang, email_verified_at, created_at) VALUES (?, 'admin', ?, ?, ?, ?, ?, ?)")
      .run(o.a, login, email, String(o.name || login).slice(0, 120), o.lang ?? "en", email ? Date.now() : null, Date.now());
    await members.add({ id: o.a, kind: "admin", login, email, name: String(o.name || login).slice(0, 120) });
    members.patch(o.a, { owner: true });
  }

  // ---------- commands of the cell ----------
  /** A new organization: empty books with a structure template, the company name, the owner, sample data on request. */
  async function init({ name, preset = "retail", currency, lang, owner, sample }) {
    if (!store.get("settings", "main")) await store.tx(() => initInstance(store, { preset: PRESETS[preset] ? preset : "retail", newId, now: Date.now() }));
    const s = await settingsOf(store);
    s.company = { ...s.company, name: String(name ?? "").trim().slice(0, 120) };
    if (["GEL", "USD", "EUR"].includes(currency)) s.currency = currency;
    if (lang) s.lang = lang;
    store.put("settings", { ...s, id: "main" });
    config.set("auth", { ...auth.conf(), signup: false });
    if (owner) {
      await ensureOwner({ a: owner.id, login: owner.login, name: owner.name, email: owner.email, lang: owner.lang });
      if (sample) await store.tx(() => handle(store, { ...systemCtx(), user: { id: owner.id, name: owner.name, kind: "admin", sites: [] } }, "POST", "sample", {}));
    }
  }

  async function hourly() {
    db.query("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
    db.query("DELETE FROM tokens WHERE expires_at < ?").run(Date.now() - DAY);
    db.query("DELETE FROM auth_log WHERE at < ?").run(Date.now() - 365 * DAY);
    if (!WRITABLE.has(ent().status)) return;
    try {
      await checkRecords(store, (assetId, res) => store.tx(() => handle(store, systemCtx(), "POST", `assets/${assetId}/checked`, res)));
      deliver(await store.tx(() => sweep(store, systemCtx())));
    } catch (err) { console.error("sweep", id, err); }
  }

  function newNotice(kind, params, aud, link) {
    const nt = { id: newId(), at: Date.now(), kind, params, sev: NOTICE_KINDS[kind]?.sev ?? "info", link, aud };
    store.put("notices", nt);
    deliver([nt]);
  }

  return {
    id, n, dir, db, store, config, auth, api, init, hourly, usage, newNotice,
    tick: () => integrations.tick(),
    setEnt(e) { config.set("entitlements", e); },
    ent, supportUntil, idleFor: () => Date.now() - lastActive,
    dbBytes: () => { try { return statSync(join(dir, "iams.sqlite")).size; } catch { return 0; } },
    close() { try { db.close(); } catch { /* closed */ } },
  };
}
