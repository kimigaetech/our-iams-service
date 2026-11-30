// Administration of the instance (administrators and root): sign-up and sign-in rules, Google / Microsoft,
// mail, the Telegram bot, support contacts, the sign-in log, and what only the server knows about accounts
// (passwords, invitations, linked channels).
import { json, fail, body } from "./http.js";
import { DEFAULT_POLICY, checkPassword } from "../shared/password.js";
import { DEFAULT_OAUTH } from "./oauth.js";
import { DEFAULT_SUPPORT } from "./support.js";
import { letter } from "./mail/texts.js";

const MASK = "••••••";

export function makeAdmin({ db, config, box, mail, auth, telegram, appUrl }) {
  const mask = (v) => (v ? MASK : "");
  return async function admin(req, p, user) {
    const M = req.method;

    if (p === "config" && M === "GET") {
      const o = auth.oauthConf();
      const m = mail.conf();
      const tg = telegram.conf();
      return json({
        appUrl,
        auth: auth.conf(),
        oauth: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { ...v, secret: mask(v.secret) }])),
        oauthRedirect: Object.fromEntries(Object.keys(o).map((k) => [k, `${appUrl}/api/auth/oauth/${k}/callback`])),
        mail: { ...m, dkim: m.dkim ? "set" : "", relay: { ...m.relay, pass: mask(m.relay.pass) } },
        mailEffective: { from: mail.effective().from, helo: mail.effective().helo, domain: mail.effective().domain },
        telegram: { on: tg.on, token: mask(tg.token), username: tg.username, mode: tg.mode, supportChat: tg.supportChat ? tg.supportTitle || tg.supportChat : "", webhook: `${appUrl}/api/telegram/webhook` },
        support: config.get("support", DEFAULT_SUPPORT),
      });
    }
    if (p === "auth" && M === "PUT") {
      const b = await body(req);
      const a = auth.conf();
      if ("signup" in b) a.signup = !!b.signup;
      if (b.require) a.require = { email: !!b.require.email, telegram: !!b.require.telegram };
      if (typeof b.template === "string") a.template = b.template.slice(0, 40);
      if ("autoApprove" in b) a.autoApprove = !!b.autoApprove;
      if (["off", "soft", "strict"].includes(b.emailMode)) a.emailMode = b.emailMode;
      if (b.policy) a.policy = {
        minLength: Math.min(64, Math.max(8, Math.round(Number(b.policy.minLength) || DEFAULT_POLICY.minLength))),
        minEntropy: Math.min(128, Math.max(28, Math.round(Number(b.policy.minEntropy) || DEFAULT_POLICY.minEntropy))),
        classesUntil: Math.min(160, Math.max(28, Math.round(Number(b.policy.classesUntil) || DEFAULT_POLICY.classesUntil))),
      };
      if (b.verifyHours) a.verifyHours = Math.min(168, Math.max(1, Math.round(Number(b.verifyHours))));
      config.set("auth", a);
      return json({ ok: true });
    }
    if (p === "oauth" && M === "PUT") {
      const b = await body(req);
      const o = auth.oauthConf();
      for (const k of Object.keys(DEFAULT_OAUTH)) {
        if (!b[k]) continue;
        o[k] = {
          ...o[k], on: !!b[k].on, clientId: String(b[k].clientId ?? o[k].clientId).trim().slice(0, 300),
          ...(b[k].secret && b[k].secret !== MASK ? { secret: box.seal(String(b[k].secret).trim()) } : {}),
          ...(k === "microsoft" ? { tenant: /^[\w.-]{1,100}$/.test(b[k].tenant ?? "") ? b[k].tenant : "common" } : {}),
        };
      }
      config.set("oauth", o);
      return json({ ok: true });
    }
    if (p === "mail" && M === "PUT") {
      const b = await body(req);
      const patch = {};
      for (const k of ["mode", "fromLocal", "domain", "selector", "helo", "ip"]) if (k in b) patch[k] = String(b[k] ?? "").trim().toLowerCase();
      if ("fromName" in b) patch.fromName = String(b.fromName ?? "").trim();
      if (b.relay) patch.relay = { host: String(b.relay.host ?? "").trim().toLowerCase(), port: Number(b.relay.port), secure: !!b.relay.secure, user: String(b.relay.user ?? "").trim(), pass: b.relay.pass && b.relay.pass !== MASK ? String(b.relay.pass) : "" };
      const r = mail.save(patch);
      return r.error ? fail(400, "err.mailField", { field: r.error }) : json({ ok: true });
    }
    if (p === "mail/key" && M === "POST") return json({ publicKey: mail.newKey() });
    if (p === "mail/dns" && M === "GET") return json({ rows: await mail.checkDns() });
    if (p === "mail/test" && M === "POST") {
      const b = await body(req);
      const to = String(b.to ?? "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return fail(400, "err.email");
      mail.enqueue("test", to, letter("test", user.lang, {}));
      return json({ ok: true });
    }
    if (p === "mail/log" && M === "GET") return json({ items: mail.recent(80) });

    if (p === "telegram" && M === "PUT") {
      const b = await body(req);
      try { await telegram.save(b); } catch (e) { return fail(400, e.code ?? "err.telegram", e.params ?? {}); }
      return json({ ok: true });
    }
    if (p === "telegram/bind" && M === "POST") {
      if (!telegram.ready()) return fail(400, "err.telegramOff");
      return json({ code: telegram.bindCode(), username: telegram.conf().username });
    }
    if (p === "telegram/test" && M === "POST") {
      const chat = telegram.conf().supportChat;
      if (!chat) return fail(400, "err.noSupportChat");
      return (await telegram.send(chat, `✓ ${new URL(appUrl).host}: test`)) ? json({ ok: true }) : fail(400, "err.telegram");
    }
    if (p === "support" && M === "PUT") {
      const b = await body(req);
      const wa = String(b.whatsapp ?? "").replace(/[^\d+]/g, "").slice(0, 20);
      const email = String(b.email ?? "").trim().toLowerCase();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, "err.email");
      config.set("support", { whatsapp: wa, email });
      return json({ ok: true });
    }

    if (p === "authlog" && M === "GET") {
      return json({ items: db.query("SELECT l.at, l.event, l.login, l.ip, l.ua, u.name FROM auth_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 300").all() });
    }

    // ---------- what the server knows about accounts ----------
    if (p === "accounts" && M === "GET") {
      const rows = db.query("SELECT id, kind, login, email, email_verified_at, tg_name, twofa, pass, disabled, created_at, last_seen FROM users WHERE kind != 'root'").all();
      const links = db.query("SELECT user_id, provider FROM oauth_links").all();
      return json({ items: rows.map(({ pass, ...u }) => ({ ...u, hasPassword: !!pass, verified: !!u.email_verified_at, disabled: !!u.disabled, oauth: links.filter((l) => l.user_id === u.id).map((l) => l.provider) })) });
    }
    const ma = p.match(/^accounts\/(\w+)\/(password|invite|reset|signout|verify)$/);
    if (ma && M === "POST") {
      const u = auth.userBy.id(ma[1]);
      if (!u || u.kind === "root") return fail(404, "err.notFound");
      const b = await body(req);
      if (ma[2] === "password") {
        const pw = checkPassword(b.password, auth.conf().policy, { email: u.email ?? "", name: u.name, login: u.login });
        if (!pw.ok) return fail(400, "err.passwordPolicy", { problems: pw.problems });
        db.query("UPDATE users SET pass = ? WHERE id = ?").run(await Bun.password.hash(String(b.password)), u.id);
        db.query("DELETE FROM sessions WHERE user_id = ?").run(u.id);
        return json({ ok: true });
      }
      if (ma[2] === "invite") return json({ inviteUrl: auth.invite(u, user, !!(b.byEmail && u.email)) });
      if (ma[2] === "reset") return json({ resetUrl: auth.resetLink(u) });
      if (ma[2] === "signout") { db.query("DELETE FROM sessions WHERE user_id = ?").run(u.id); return json({ ok: true }); }
      if (ma[2] === "verify") { db.query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?").run(Date.now(), u.id); return json({ ok: true }); }
    }
    return fail(404, "err.notFound");
  };
}
