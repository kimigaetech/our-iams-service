// Accounts and sign-in.
//   admin / staff  a login (nickname) and a password; e-mail and Telegram are optional unless sign-up
//                  requires them; Google / Microsoft sign-in when the administrator turns it on
//   root           LOGIN / PASSWORD from ADMIN.env next to the app, read at every attempt; no file, no root
// Sign-up: on or off; may require an e-mail and / or a linked Telegram; a new account gets the template of
// permissions chosen by the administrator, at once (auto-approval) or after approval.
// Second factor: a code by e-mail, a code by Telegram or an authenticator app (TOTP), with recovery codes.
// A forgotten password: a link by e-mail or by Telegram; support is always there for the rest.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { json, fail, redirect, cookieOf, body, ipOf, uaOf, makeThrottle, newId } from "./http.js";
import { hashToken, randomToken, sameText } from "./secrets.js";
import { checkPassword, DEFAULT_POLICY } from "../shared/password.js";
import { letter, botText } from "./mail/texts.js";
import { DEFAULT_OAUTH, PROVIDERS, startUrl, finish } from "./oauth.js";
import * as totp from "./totp.js";
import { BRAND } from "../shared/brand.js";

export const DEFAULT_AUTH = {
  signup: true, require: { email: false, telegram: false }, template: "viewer", autoApprove: false,
  emailMode: "soft", policy: DEFAULT_POLICY, verifyHours: 24,
};
const SESSION_DAYS = 30;
const DAY = 86400e3;
const LOGIN_RE = /^[a-z0-9][a-z0-9._-]{1,39}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LANGS = ["ka", "en", "ru"];

/**
 * The same accounts machinery serves the platform and every organization:
 *   base        path prefix of the app ("" for the platform, "/o/<n>" for an organization)
 *   cookieName  the session cookie (scoped to base)
 *   kinds       first: the kind of the first account; signup: the kind sign-up makes (and the one held by
 *               sign-up rules); add: kinds an administrator may give
 *   rootDir     where ADMIN.env is looked for; null: no root
 */
export function makeAuth({ db, config, box, mail, telegram, appUrl, demo, rootDir, members, base = "", cookieName = "sid", kinds = { first: "admin", signup: "staff", add: ["admin", "staff"] } }) {
  const throttle = makeThrottle();
  const conf = () => {
    const c = config.get("auth", DEFAULT_AUTH);
    c.policy = { ...DEFAULT_POLICY, ...c.policy };
    c.require = { ...DEFAULT_AUTH.require, ...c.require };
    return c;
  };
  const oauthConf = () => { const c = config.get("oauth", DEFAULT_OAUTH); for (const k of Object.keys(DEFAULT_OAUTH)) c[k] = { ...DEFAULT_OAUTH[k], ...(c[k] ?? {}) }; return c; };
  const secure = appUrl.startsWith("https");
  const cookie = (token, maxAge) => `${cookieName}=${token}; Path=${base ? `${base}/` : "/"}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  const home = (hash) => `${base}/#/${hash}`;
  const log = (req, userId, login, event) => db.query("INSERT INTO auth_log(at, user_id, login, event, ip, ua) VALUES (?, ?, ?, ?, ?, ?)").run(Date.now(), userId, login, event, ipOf(req), uaOf(req));
  const userBy = {
    id: (id) => db.query("SELECT * FROM users WHERE id = ?").get(id),
    email: (e) => db.query("SELECT * FROM users WHERE email = ?").get(e),
    login: (l) => db.query("SELECT * FROM users WHERE login = ?").get(l),
    tg: (t) => db.query("SELECT * FROM users WHERE tg_id = ?").get(String(t)),
  };
  const any = () => !!db.query("SELECT 1 FROM users WHERE kind NOT IN ('root', 'support') LIMIT 1").get();
  const langOf = (l) => (LANGS.includes(l) ? l : "en");

  // ---------- sessions ----------
  function newSession(req, userId, method, strong) {
    const token = randomToken(32);
    db.query("INSERT INTO sessions(token, user_id, created_at, expires_at, method, strong, ip, ua, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(hashToken(token), userId, Date.now(), Date.now() + SESSION_DAYS * DAY, method, strong ? 1 : 0, ipOf(req), uaOf(req), Date.now());
    return token;
  }
  const signedIn = (req, user, method, strong, extra = {}) => {
    db.query("UPDATE users SET last_seen = ? WHERE id = ?").run(Date.now(), user.id);
    log(req, user.id, user.login ?? user.email, `signin:${method}`);
    return json({ ok: true, ...extra }, 200, { "Set-Cookie": cookie(newSession(req, user.id, method, strong), SESSION_DAYS * 86400) });
  };
  function session(req) {
    const token = cookieOf(req, cookieName);
    if (!token) return null;
    const s = db.query(`SELECT u.*, s.token, s.expires_at, s.method, s.strong, s.last_at AS seen_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(hashToken(token));
    if (!s || s.expires_at < Date.now() || s.disabled) return null;
    if (Date.now() - (s.seen_at ?? 0) > 300e3) db.query("UPDATE sessions SET last_at = ? WHERE token = ?").run(Date.now(), s.token);
    return s;
  }

  // ---------- one-time tokens ----------
  function issue(kind, userId, data, ttlMs) {
    const t = randomToken(24);
    db.query("INSERT INTO tokens(id, kind, user_id, data, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").run(hashToken(t), kind, userId, JSON.stringify(data ?? {}), Date.now(), Date.now() + ttlMs);
    return t;
  }
  function take(kind, t, { keep = false } = {}) {
    const row = db.query("SELECT * FROM tokens WHERE id = ? AND kind = ?").get(hashToken(String(t ?? "")), kind);
    if (!row || row.used_at || row.expires_at < Date.now()) return null;
    if (!keep) db.query("UPDATE tokens SET used_at = ? WHERE id = ?").run(Date.now(), row.id);
    return { ...row, data: JSON.parse(row.data) };
  }
  const sixDigits = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");

  const sendVerify = (u) => {
    if (!u.email) return;
    const hours = conf().verifyHours;
    const t = issue("verify", u.id, { email: u.email }, hours * 3600e3);
    mail.enqueue("verify", u.email, letter("verify", u.lang, { hours }, `${appUrl}/api/auth/verify?t=${t}`));
  };
  const emailReady = (u) => !!(u.email && u.email_verified_at);
  const tgReady = (u) => !!(u.tg_id && telegram.ready());
  /** A code by e-mail or Telegram; returns the challenge the browser sends back with it. */
  async function sendCode(u, method, data) {
    const code = sixDigits();
    const challenge = issue("code", u.id, { ...data, method, code: hashToken(code) }, 10 * 60e3);
    if (method === "telegram") await telegram.send(u.tg_id, botText("code", u.lang, { code, host: new URL(appUrl).host }));
    else mail.enqueue("code", u.email, letter("code", u.lang, { code }));
    return challenge;
  }
  /** The second factor this account uses, if it still can be used. */
  function methodOf(u) {
    if (u.twofa === "totp" && u.totp) return "totp";
    if (u.twofa === "telegram" && tgReady(u)) return "telegram";
    if (u.twofa === "email" && emailReady(u)) return "email";
    return "";
  }
  async function challengeFor(u, data) {
    const method = methodOf(u);
    if (method === "totp") return { method, challenge: issue("code", u.id, { ...data, method }, 10 * 60e3) };
    return { method, challenge: await sendCode(u, method, data) };
  }
  /** Checks a code of a challenge: e-mail / Telegram code, an authenticator code, or a recovery code. */
  function checkCode(row, u, code, recovery) {
    if (recovery) {
      const list = JSON.parse(u.recovery || "[]");
      const h = totp.recoveryHash(code);
      if (!list.includes(h)) return false;
      db.query("UPDATE users SET recovery = ? WHERE id = ?").run(JSON.stringify(list.filter((x) => x !== h)), u.id);
      return true;
    }
    if (row.data.method === "totp") {
      const step = totp.check(box.open(u.totp), code, u.totp_step);
      if (!step) return false;
      db.query("UPDATE users SET totp_step = ? WHERE id = ?").run(step, u.id);
      return true;
    }
    return sameText(hashToken(String(code ?? "").trim()), row.data.code);
  }

  function readRoot() {
    if (!rootDir) return null;
    const f = join(rootDir, "ADMIN.env");
    if (!existsSync(f)) return null;
    const kv = Object.fromEntries(readFileSync(f, "utf8").split(/\r?\n/).map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
    return kv.LOGIN && kv.PASSWORD ? { login: kv.LOGIN, password: kv.PASSWORD } : null;
  }

  /**
   * A new account: the users row here, its record of permissions in the books (members.add). The first
   * account of an empty instance is its administrator.
   */
  async function createAccount({ login, name, email, password, lang, verified, by = null, kind, template, pending, perms, sites, instance }) {
    const first = !any();
    const id = newId();
    const k = first ? kinds.first : kinds.add.includes(kind) ? kind : kinds.signup;
    db.query("INSERT INTO users(id, kind, login, email, name, pass, lang, email_verified_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, k, login, email || null, String(name || login).trim().slice(0, 120), password ? await Bun.password.hash(String(password)) : "", langOf(lang), verified ? Date.now() : null, by, Date.now());
    await members.add({ id, kind: k, login, email: email || null, name: String(name || login).trim().slice(0, 120), template, pending: !first && pending, perms, sites, first, by, instance: first ? instance : null });
    return userBy.id(id);
  }
  /** A free login made of a name or an address: "Nino Beridze" → "nino.beridze", "nino-2" when taken. */
  function freeLogin(seed) {
    const base = String(seed ?? "").toLowerCase().split("@")[0].normalize("NFKD").replace(/[^a-z0-9._-]+/g, ".").replace(/^[._-]+|[._-]+$/g, "").slice(0, 30) || "user";
    let l = LOGIN_RE.test(base) ? base : `user.${base}`.slice(0, 30);
    for (let i = 2; userBy.login(l); i++) l = `${base}-${i}`;
    return l;
  }

  /**
   * What a signed-in session still has to do before it may work: confirm e-mail, link Telegram. These are
   * rules of sign-up: accounts an administrator made, and administrators themselves, are not held by them.
   */
  function gates(s) {
    const c = conf();
    const out = [];
    if (s.kind !== kinds.signup || s.created_by) return out;
    if (c.require.email && (!s.email || (!s.email_verified_at && c.emailMode !== "off"))) out.push("email");
    if (c.require.telegram && telegram.ready() && !s.tg_id) out.push("telegram");
    return out;
  }

  // ---------- routes without a session ----------
  async function routes(req, url, p, M, server) {
    const ip = ipOf(req, server);
    const c = conf();

    if (p === "auth/signup" && M === "POST") {
      if (demo) return fail(403, "err.demoServer");
      // The first account of an empty instance can always be made: it is the administrator.
      if (!c.signup && any()) return fail(403, "err.signupClosed");
      if (throttle(`signup|${ip}`, 5, 3600e3)) return fail(429, "err.tooMany");
      const b = await body(req);
      const login = String(b.login ?? "").trim().toLowerCase();
      const email = String(b.email ?? "").trim().toLowerCase();
      if (!LOGIN_RE.test(login)) return fail(400, "err.login");
      if (userBy.login(login)) return fail(400, "err.loginTaken", { login });
      if (email && (!EMAIL_RE.test(email) || email.length > 200)) return fail(400, "err.email");
      if (c.require.email && !email && any()) return fail(400, "err.emailRequired");
      if (email && userBy.email(email)) return fail(400, "err.emailTaken");
      const pw = checkPassword(b.password, c.policy, { email, name: b.name, login });
      if (!pw.ok) return fail(400, "err.passwordPolicy", { problems: pw.problems });
      const u = await createAccount({ login, name: b.name, email, password: b.password, lang: b.lang, verified: c.emailMode === "off", template: c.template, pending: !c.autoApprove, instance: b.instance });
      if (u.email && c.emailMode !== "off") sendVerify(u);
      log(req, u.id, login, "signup");
      if (u.email && c.emailMode === "strict" && u.kind !== "admin") return json({ ok: true, verify: true });
      return signedIn(req, u, "password", false);
    }

    if (p === "auth/signin" && M === "POST") {
      const b = await body(req);
      const login = String(b.login ?? "").trim().toLowerCase();
      if (throttle(`signin|${ip}|${login}`, 8) || throttle(`signin|${ip}`, 40)) return fail(429, "err.tooMany");
      const root = readRoot();
      if (root && login === root.login.toLowerCase() && sameText(String(b.password ?? ""), root.password)) {
        db.query("INSERT INTO users(id, kind, login, name, created_at) VALUES ('root', 'root', NULL, 'root', ?) ON CONFLICT(id) DO UPDATE SET disabled = 0").run(Date.now());
        return signedIn(req, userBy.id("root"), "root", true);
      }
      const u = login.includes("@") ? userBy.email(login) : userBy.login(login);
      if (!u || !u.pass || u.disabled || u.kind === "root" || u.kind === "support" || !(await Bun.password.verify(String(b.password ?? ""), u.pass))) { log(req, u?.id ?? null, login, "signin:fail"); return fail(400, "err.signin"); }
      if (u.email && !u.email_verified_at && c.emailMode === "strict" && c.require.email) {
        if (!throttle(`verify|${u.id}`, 3, 3600e3)) sendVerify(u);
        return fail(403, "err.verifyFirst");
      }
      if (methodOf(u)) return json({ twofa: true, ...(await challengeFor(u, { purpose: "signin" })) });
      return signedIn(req, u, "password", false);
    }

    if (p === "auth/2fa" && M === "POST") {
      const b = await body(req);
      if (throttle(`2fa|${ip}`, 20)) return fail(429, "err.tooMany");
      const row = db.query("SELECT * FROM tokens WHERE id = ? AND kind = 'code'").get(hashToken(String(b.challenge ?? "")));
      if (!row || row.used_at || row.expires_at < Date.now() || row.tries >= 5) return fail(400, "err.codeExpired");
      row.data = JSON.parse(row.data);
      const u = userBy.id(row.user_id);
      if (!u || u.disabled) return fail(400, "err.signin");
      if (!checkCode(row, u, b.code, !!b.recovery)) {
        db.query("UPDATE tokens SET tries = tries + 1 WHERE id = ?").run(row.id);
        return fail(400, "err.code");
      }
      db.query("UPDATE tokens SET used_at = ? WHERE id = ?").run(Date.now(), row.id);
      if (b.recovery) log(req, u.id, u.login, "2fa:recovery");
      // A code asked by a signed-in session (the instance requires a second factor) makes that session strong.
      if (row.data.purpose === "stepup") {
        db.query("UPDATE sessions SET strong = 1 WHERE token = ? AND user_id = ?").run(row.data.session, u.id);
        return json({ ok: true });
      }
      return signedIn(req, u, row.data.method || "code", true);
    }

    if (p === "auth/verify" && M === "GET") {
      const tk = take("verify", url.searchParams.get("t"));
      if (!tk) return redirect(home("signin?verify=expired"));
      db.query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ? AND email = ?").run(Date.now(), tk.user_id, tk.data.email);
      return redirect(home("?verified=1"));
    }

    // A forgotten password: the person chooses where the link goes. The answer is the same whether such an
    // account exists or not.
    if (p === "auth/forgot" && M === "POST") {
      const b = await body(req);
      if (throttle(`forgot|${ip}`, 5, 3600e3)) return fail(429, "err.tooMany");
      const by = b.channel === "telegram" ? "telegram" : "email";
      const key = String(b.login ?? b.email ?? "").trim().toLowerCase().replace(/^@/, "");
      const u = by === "email" ? userBy.email(key) : (userBy.login(key) ?? db.query("SELECT * FROM users WHERE lower(tg_name) = ?").get(key));
      if (u && !u.disabled && u.kind !== "root" && u.kind !== "support" && !throttle(`forgot|${u.id}`, 3, 3600e3)) {
        const t = issue("reset", u.id, { via: by }, 3600e3);
        const link = `${appUrl}/#/reset?t=${t}`;
        if (by === "email" && u.email) mail.enqueue("reset", u.email, letter("reset", u.lang, {}, link));
        if (by === "telegram" && u.tg_id) await telegram.send(u.tg_id, botText("reset", u.lang, { link }));
      }
      return json({ ok: true });
    }

    if (p === "auth/reset" && M === "POST") {
      const b = await body(req);
      const row = take("reset", b.token, { keep: true });
      if (!row) return fail(400, "err.linkExpired");
      const u = userBy.id(row.user_id);
      const pw = checkPassword(b.password, c.policy, { email: u.email ?? "", name: u.name, login: u.login ?? "" });
      if (!pw.ok) return fail(400, "err.passwordPolicy", { problems: pw.problems });
      take("reset", b.token);
      // A link by e-mail reached the box: the address is confirmed too.
      db.query("UPDATE users SET pass = ?, email_verified_at = CASE WHEN ? = 'email' THEN COALESCE(email_verified_at, ?) ELSE email_verified_at END WHERE id = ?")
        .run(await Bun.password.hash(String(b.password)), row.data.via ?? "", Date.now(), u.id);
      db.query("DELETE FROM sessions WHERE user_id = ?").run(u.id);
      log(req, u.id, u.login, "password:reset");
      return json({ ok: true, login: u.login });
    }

    if (p === "auth/invite" && M === "GET") {
      const row = take("invite", url.searchParams.get("t"), { keep: true });
      if (!row) return fail(400, "err.linkExpired");
      const u = userBy.id(row.user_id);
      return json({ login: u?.login, name: u?.name, email: u?.email, kind: u?.kind, by: row.data.by, hasPassword: !!u?.pass });
    }
    if (p === "auth/invite" && M === "POST") {
      const b = await body(req);
      const row = take("invite", b.token, { keep: true });
      if (!row) return fail(400, "err.linkExpired");
      const u = userBy.id(row.user_id);
      if (!u) return fail(400, "err.linkExpired");
      const pw = checkPassword(b.password, c.policy, { email: u.email ?? "", name: b.name || u.name, login: u.login });
      if (!pw.ok) return fail(400, "err.passwordPolicy", { problems: pw.problems });
      db.query("UPDATE users SET pass = ?, name = ? WHERE id = ?").run(await Bun.password.hash(String(b.password)), String(b.name || u.name).slice(0, 120), u.id);
      take("invite", b.token);
      // An invitation sent by e-mail confirms the address.
      if (row.data.via === "email") db.query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?").run(Date.now(), u.id);
      return signedIn(req, userBy.id(u.id), "invite", false);
    }

    // OAuth: start and callback are plain browser navigations.
    const om = p.match(/^auth\/oauth\/(google|microsoft)\/(start|callback)$/);
    if (om && M === "GET") return oauth(req, url, om[1], om[2]);

    return null;
  }

  // ---------- OAuth ----------
  async function oauth(req, url, name, step) {
    const pc = oauthConf()[name];
    if (demo || !pc.on || !pc.clientId) return redirect(home("signin?oauth=off"));
    const redirectUri = `${appUrl}/api/auth/oauth/${name}/callback`;
    if (step === "start") {
      const s = session(req);
      const link = url.searchParams.get("link") === "1" && s ? s.id : null;
      const st = startUrl(name, pc, redirectUri);
      db.query("INSERT INTO tokens(id, kind, user_id, data, created_at, expires_at) VALUES (?, 'oauth', ?, ?, ?, ?)").run(hashToken(st.state), link, JSON.stringify({ verifier: st.verifier, name }), Date.now(), Date.now() + 600e3);
      return redirect(st.url);
    }
    const tk = take("oauth", url.searchParams.get("state"));
    if (!tk || tk.data.name !== name || !url.searchParams.get("code")) return redirect(home("signin?oauth=failed"));
    let claims;
    try { claims = await finish(name, pc, box.open(pc.secret), redirectUri, url.searchParams.get("code"), tk.data.verifier); }
    catch (e) { console.error("oauth", name, e.message); return redirect(home("signin?oauth=failed")); }
    const linked = db.query("SELECT user_id FROM oauth_links WHERE provider = ? AND sub = ?").get(name, claims.sub);
    if (tk.user_id) {
      if (linked && linked.user_id !== tk.user_id) return redirect(home("profile?oauth=taken"));
      db.query("INSERT OR IGNORE INTO oauth_links(provider, sub, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)").run(name, claims.sub, tk.user_id, claims.email, Date.now());
      log(req, tk.user_id, claims.email, `link:${name}`);
      return redirect(home("profile?oauth=linked"));
    }
    let u = linked ? userBy.id(linked.user_id) : null;
    if (!u && claims.email) {
      const byMail = userBy.email(claims.email);
      if (byMail) {
        // Only an address the provider vouches for joins an existing account; otherwise link it from the profile.
        if (!claims.verified) return redirect(home("signin?oauth=link"));
        u = byMail;
        db.query("INSERT INTO oauth_links(provider, sub, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)").run(name, claims.sub, u.id, claims.email, Date.now());
      }
    }
    if (!u) {
      const c = conf();
      if ((!c.signup && any()) || !claims.email) return redirect(home("signin?oauth=nosignup"));
      u = await createAccount({ login: freeLogin(claims.email), name: claims.name || claims.email, email: claims.email, verified: claims.verified, template: c.template, pending: !c.autoApprove });
      db.query("INSERT INTO oauth_links(provider, sub, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)").run(name, claims.sub, u.id, claims.email, Date.now());
      if (!claims.verified) sendVerify(u);
    }
    if (u.disabled) return redirect(home("signin?oauth=disabled"));
    const res = signedIn(req, u, name, true);
    return redirect(home(""), { "Set-Cookie": res.headers.get("Set-Cookie") });
  }

  // ---------- Telegram: /start <token> ----------
  telegram.on.start = async (payload, from) => {
    const tk = take("tglink", payload);
    if (!tk) return botText("linkExpired", "en");
    const u = userBy.id(tk.user_id);
    if (!u) return botText("linkExpired", "en");
    const other = userBy.tg(from.id);
    if (other && other.id !== u.id) return botText("tgTaken", u.lang, { login: other.login });
    db.query("UPDATE users SET tg_id = ?, tg_name = ? WHERE id = ?").run(from.id, from.username || from.name, u.id);
    db.query("INSERT INTO auth_log(at, user_id, login, event, ip, ua) VALUES (?, ?, ?, 'telegram:link', 'telegram', '')").run(Date.now(), u.id, u.login);
    return botText("linked", u.lang, { login: u.login, host: new URL(appUrl).host });
  };

  // ---------- routes of a signed-in session ----------
  async function sessionRoutes(req, p, M, s) {
    if (p === "auth/verify/resend" && M === "POST") {
      if (s.email_verified_at || !s.email) return json({ ok: true });
      if (throttle(`verify|${s.id}`, 3, 3600e3)) return fail(429, "err.tooMany");
      sendVerify(s);
      return json({ ok: true });
    }
    if (p === "auth/stepup" && M === "POST") {
      if (!methodOf(s)) return fail(400, "err.no2fa");
      if (throttle(`stepup|${s.id}`, 5, 3600e3)) return fail(429, "err.tooMany");
      return json(await challengeFor(s, { purpose: "stepup", session: s.token }));
    }
    if (p === "auth/profile" && M === "POST") {
      const b = await body(req);
      if (s.kind === "root") return fail(400, "err.rootFixed");
      if (b.name) db.query("UPDATE users SET name = ? WHERE id = ?").run(String(b.name).slice(0, 120), s.id);
      if (b.lang && LANGS.includes(b.lang)) db.query("UPDATE users SET lang = ? WHERE id = ?").run(b.lang, s.id);
      if ("email" in b) {
        const email = String(b.email ?? "").trim().toLowerCase();
        if (email !== (s.email ?? "")) {
          if (!email && conf().require.email) return fail(400, "err.emailRequired");
          if (email && !EMAIL_RE.test(email)) return fail(400, "err.email");
          if (email && userBy.email(email)) return fail(400, "err.emailTaken");
          if (!email && s.twofa === "email") return fail(400, "err.twofaUses");
          db.query("UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?").run(email || null, conf().emailMode === "off" && email ? Date.now() : null, s.id);
          if (email && conf().emailMode !== "off") sendVerify(userBy.id(s.id));
          members.patch(s.id, { email: email || null });
        }
      }
      if (b.newPassword) {
        if (s.pass && !(await Bun.password.verify(String(b.password ?? ""), s.pass))) return fail(400, "err.password");
        const pw = checkPassword(b.newPassword, conf().policy, { email: s.email ?? "", name: s.name, login: s.login ?? "" });
        if (!pw.ok) return fail(400, "err.passwordPolicy", { problems: pw.problems });
        db.query("UPDATE users SET pass = ? WHERE id = ?").run(await Bun.password.hash(String(b.newPassword)), s.id);
        db.query("DELETE FROM sessions WHERE user_id = ? AND token != ?").run(s.id, s.token);
        log(req, s.id, s.login, "password:change");
      }
      return json({ ok: true });
    }

    // Second factor: e-mail / Telegram (a code confirms the channel) or an authenticator app.
    if (p === "auth/2fa/setup" && M === "POST") {
      const b = await body(req);
      if (throttle(`2fasetup|${s.id}`, 8, 3600e3)) return fail(429, "err.tooMany");
      if (b.method === "email") {
        if (!emailReady(s)) return fail(400, "err.noEmail2fa");
        return json({ method: "email", challenge: await sendCode(s, "email", { purpose: "setup" }) });
      }
      if (b.method === "telegram") {
        if (!tgReady(s)) return fail(400, "err.noTelegram2fa");
        return json({ method: "telegram", challenge: await sendCode(s, "telegram", { purpose: "setup" }) });
      }
      if (b.method === "totp") {
        const secret = totp.newSecret();
        const challenge = issue("code", s.id, { purpose: "setup", method: "totp", secret: box.seal(secret) }, 15 * 60e3);
        return json({ method: "totp", challenge, secret, url: totp.otpauthUrl(secret, s.login ?? s.name, BRAND.name) });
      }
      return fail(400, "err.method");
    }
    if (p === "auth/2fa/confirm" && M === "POST") {
      const b = await body(req);
      const row = take("code", b.challenge, { keep: true });
      if (!row || row.user_id !== s.id || row.data.purpose !== "setup" || row.tries >= 5) return fail(400, "err.codeExpired");
      const ok = row.data.method === "totp"
        ? totp.check(box.open(row.data.secret), b.code)
        : sameText(hashToken(String(b.code ?? "").trim()), row.data.code);
      if (!ok) { db.query("UPDATE tokens SET tries = tries + 1 WHERE id = ?").run(row.id); return fail(400, "err.code"); }
      take("code", b.challenge);
      const rc = totp.recoveryCodes();
      db.query("UPDATE users SET twofa = ?, totp = ?, totp_step = ?, recovery = ? WHERE id = ?")
        .run(row.data.method, row.data.method === "totp" ? row.data.secret : "", row.data.method === "totp" ? ok : 0, JSON.stringify(rc.hashes), s.id);
      db.query("UPDATE sessions SET strong = 1 WHERE token = ?").run(s.token);
      log(req, s.id, s.login, `2fa:on:${row.data.method}`);
      return json({ ok: true, recovery: rc.codes });
    }
    if (p === "auth/2fa/off" && M === "POST") {
      const b = await body(req);
      if (s.pass && !(await Bun.password.verify(String(b.password ?? ""), s.pass))) return fail(400, "err.password");
      db.query("UPDATE users SET twofa = '', totp = '', totp_step = 0, recovery = '[]' WHERE id = ?").run(s.id);
      log(req, s.id, s.login, "2fa:off");
      return json({ ok: true });
    }
    if (p === "auth/recovery" && M === "POST") {
      const b = await body(req);
      if (!s.twofa) return fail(400, "err.no2fa");
      if (s.pass && !(await Bun.password.verify(String(b.password ?? ""), s.pass))) return fail(400, "err.password");
      const rc = totp.recoveryCodes();
      db.query("UPDATE users SET recovery = ? WHERE id = ?").run(JSON.stringify(rc.hashes), s.id);
      return json({ codes: rc.codes });
    }

    // Telegram: a link that opens the bot with a one-time token; unlinking.
    if (p === "auth/telegram" && M === "POST") {
      if (!telegram.ready()) return fail(400, "err.telegramOff");
      // base64url fits the payload of a Telegram start link (A-Z, a-z, 0-9, _ and -).
      return json({ url: telegram.link(issue("tglink", s.id, {}, 30 * 60e3)) });
    }
    if (p === "auth/telegram" && M === "DELETE") {
      if (conf().require.telegram && telegram.ready()) return fail(400, "err.telegramRequired");
      if (s.twofa === "telegram") return fail(400, "err.twofaUses");
      db.query("UPDATE users SET tg_id = NULL, tg_name = NULL WHERE id = ?").run(s.id);
      return json({ ok: true });
    }

    if (p === "auth/sessions" && M === "GET") {
      const rows = db.query("SELECT token, created_at, last_at, method, ip, ua FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_at DESC").all(s.id, Date.now());
      return json({ items: rows.map((r) => ({ id: r.token.slice(0, 16), current: r.token === s.token, createdAt: r.created_at, lastAt: r.last_at, method: r.method, ip: r.ip, ua: r.ua })) });
    }
    const ms = p.match(/^auth\/sessions\/([0-9a-f]{16})$/);
    if (ms && M === "DELETE") {
      db.query("DELETE FROM sessions WHERE user_id = ? AND substr(token, 1, 16) = ?").run(s.id, ms[1]);
      return json({ ok: true });
    }
    if (p === "auth/links" && M === "GET") {
      const oc = oauthConf();
      return json({
        providers: Object.keys(PROVIDERS).filter((k) => oc[k].on && oc[k].clientId),
        items: db.query("SELECT provider, email, created_at FROM oauth_links WHERE user_id = ?").all(s.id),
        hasPassword: !!s.pass,
      });
    }
    const ml = p.match(/^auth\/links\/(google|microsoft)$/);
    if (ml && M === "DELETE") {
      const n = db.query("SELECT count(*) n FROM oauth_links WHERE user_id = ?").get(s.id).n;
      if (!s.pass && n <= 1) return fail(400, "err.lastSignin");
      db.query("DELETE FROM oauth_links WHERE user_id = ? AND provider = ?").run(s.id, ml[1]);
      return json({ ok: true });
    }
    if (p === "auth/log" && M === "GET") {
      return json({ items: db.query("SELECT at, event, ip, ua FROM auth_log WHERE user_id = ? ORDER BY id DESC LIMIT 30").all(s.id) });
    }
    return null;
  }

  // ---------- accounts made by an administrator ----------
  /**
   * POST members: the account is made here (login, name, optional e-mail; a password now, or an invitation
   * link the administrator hands over or that goes by e-mail), then its record in the books.
   */
  async function addAccount(b, by) {
    const c = conf();
    const login = String(b.login ?? "").trim().toLowerCase();
    if (!LOGIN_RE.test(login)) return fail(400, "err.login");
    if (userBy.login(login)) return fail(400, "err.loginTaken", { login });
    const email = String(b.email ?? "").trim().toLowerCase();
    if (email && !EMAIL_RE.test(email)) return fail(400, "err.email");
    if (email && userBy.email(email)) return fail(400, "err.emailTaken");
    if (b.password) {
      const pw = checkPassword(b.password, c.policy, { email, name: b.name, login });
      if (!pw.ok) return fail(400, "err.passwordPolicy", { problems: pw.problems });
    }
    const u = await createAccount({ login, name: b.name, email, password: b.password, lang: by.lang, verified: false, by: by.id, kind: b.kind, template: b.template, pending: false, perms: b.perms, sites: b.sites });
    return { user: u, inviteUrl: b.password ? null : invite(u, by, !!(email && b.sendInvite)) };
  }
  /** An invitation link for an account without a password; by e-mail when asked and possible. */
  function invite(u, by, byEmail = false) {
    db.query("UPDATE tokens SET used_at = ? WHERE kind = 'invite' AND user_id = ? AND used_at IS NULL").run(Date.now(), u.id);
    const t = issue("invite", u.id, { by: by.name, via: byEmail ? "email" : "link" }, 7 * DAY);
    const link = `${appUrl}/#/invite?t=${t}`;
    if (byEmail && u.email) mail.enqueue("invite", u.email, letter("invite", u.lang, { by: by.name, org: members.name(), login: u.login }, link));
    return link;
  }
  /** A password reset link an administrator hands over, e.g. from a support conversation. */
  const resetLink = (u) => `${appUrl}/#/reset?t=${issue("reset", u.id, { via: "admin" }, DAY)}`;

  return {
    conf, oauthConf, session, routes, sessionRoutes, addAccount, invite, resetLink, userBy, cookie, log, gates, methodOf,
    publicConf() {
      const oc = oauthConf();
      const c = conf();
      return {
        emailMode: c.emailMode, policy: c.policy, signup: c.signup || !any(), first: !any(), require: c.require, approval: !c.autoApprove,
        oauth: Object.keys(PROVIDERS).filter((k) => oc[k].on && oc[k].clientId), telegram: telegram.publicConf(),
      };
    },
  };
}
