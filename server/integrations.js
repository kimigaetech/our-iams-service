// Integrations with other systems:
//   API tokens   /api/v1/<path> with "Authorization: Bearer iams_…" answers like /api/books/<path>, with the
//                permissions the token was given; tokens are stored as hashes and shown once
//   webhooks     events (operation created / updated, request created / updated, units imported) are POSTed
//                as JSON to the given URLs, signed with HMAC-SHA256, retried for 48 hours
import { createHmac } from "node:crypto";
import { json, fail, body, newId, makeThrottle } from "./http.js";
import { hashToken, randomToken } from "./secrets.js";
import { publicAddress } from "./netcheck.js";
import { cleanPerms } from "../shared/model.js";

export const EVENTS = ["op.created", "op.updated", "request.created", "request.updated", "units.imported"];
const RETRY_MIN = [1, 5, 15, 30, 60, 120, 240, 480, 720];

export function makeIntegrations({ db, store, box, call, demo }) {
  const throttle = makeThrottle();
  const q = {
    tokens: db.query("SELECT id, name, perms, created_at, last_used, expires_at, revoked_at FROM api_tokens ORDER BY created_at DESC"),
    token: db.query("SELECT * FROM api_tokens WHERE hash = ?"),
    put: db.query("INSERT INTO hook_queue(hook_id, event, body, next_at, created_at) VALUES (?, ?, ?, ?, ?)"),
    due: db.query("SELECT * FROM hook_queue WHERE status = 'queued' AND next_at <= ? ORDER BY next_at LIMIT 20"),
    done: db.query("UPDATE hook_queue SET status = ?, attempts = attempts + 1, done_at = ?, last_code = ?, last_text = ? WHERE id = ?"),
    retry: db.query("UPDATE hook_queue SET attempts = attempts + 1, next_at = ?, last_code = ?, last_text = ? WHERE id = ?"),
    log: db.query("SELECT id, hook_id, event, status, attempts, created_at, done_at, last_code, last_text FROM hook_queue ORDER BY id DESC LIMIT 50"),
  };
  /** /api/v1/…: the API for other systems of the company. */
  async function bearer(req, url) {
    const m = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(iams_[\w-]+)$/);
    if (!m) return fail(401, "err.token");
    const tk = q.token.get(hashToken(m[1]));
    if (!tk || tk.revoked_at || (tk.expires_at && tk.expires_at < Date.now())) return fail(401, "err.token");
    if (throttle(`api|${tk.id}`, 600, 60e3)) return fail(429, "err.tooMany");
    db.query("UPDATE api_tokens SET last_used = ? WHERE id = ?").run(Date.now(), tk.id);
    const rest = url.pathname.slice("/api/v1/".length);
    const user = { id: `api:${tk.id}`, name: `API · ${tk.name}`, kind: "staff", perms: JSON.parse(tk.perms || "[]"), sites: [] };
    return call(req, url, rest, req.method, { user, strong: true, api: true });
  }

  /** Settings → Integrations, for administrators. */
  async function session(req, url, p, M, { user, admin }) {
    if (!p.startsWith("integrations/")) return null;
    if (!admin) return fail(403, "err.forbidden", { perm: "settings" });
    if (demo) return fail(400, "err.demoServerOnly");
    const rest = p.slice(13);
    if (rest === "tokens" && M === "GET") return json({ items: q.tokens.all().map((t) => ({ ...t, perms: JSON.parse(t.perms || "[]") })) });
    if (rest === "tokens" && M === "POST") {
      const b = await body(req);
      const perms = cleanPerms(b.perms);
      const token = `iams_${randomToken(30)}`;
      const days = Math.min(3650, Math.max(0, Math.round(Number(b.days) || 0)));
      db.query("INSERT INTO api_tokens(id, name, hash, perms, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(newId(), String(b.name || "API").slice(0, 80), hashToken(token), JSON.stringify(perms), user.id, Date.now(), days ? Date.now() + days * 86400e3 : null);
      return json({ token });
    }
    const mt = rest.match(/^tokens\/(\w+)$/);
    if (mt && M === "DELETE") { db.query("UPDATE api_tokens SET revoked_at = ? WHERE id = ?").run(Date.now(), mt[1]); return json({ ok: true }); }

    if (rest === "hooks" && M === "GET") return json({ items: store.list("webhooks").map(({ secret, ...h }) => ({ ...h, secret: !!secret })), events: EVENTS });
    if (rest === "hooks" && M === "POST") {
      const b = await body(req);
      const bad = await checkUrl(b.url);
      if (bad) return fail(400, bad);
      const secret = randomToken(24);
      const h = { id: newId(), url: String(b.url).trim(), events: (b.events ?? []).filter((e) => EVENTS.includes(e)), active: true, secret: box.seal(secret), createdAt: Date.now() };
      store.put("webhooks", h);
      return json({ id: h.id, secret });
    }
    const mh = rest.match(/^hooks\/(\w+)(?:\/(test))?$/);
    if (mh) {
      const h = store.get("webhooks", mh[1]);
      if (!h) return fail(404, "err.notFound");
      if (M === "PATCH") {
        const b = await body(req);
        if (b.url && b.url !== h.url) { const bad = await checkUrl(b.url); if (bad) return fail(400, bad); h.url = String(b.url).trim(); }
        if (b.events) h.events = b.events.filter((e) => EVENTS.includes(e));
        if ("active" in b) h.active = !!b.active;
        store.put("webhooks", h);
        return json({ ok: true });
      }
      if (M === "DELETE") { store.del("webhooks", h.id); return json({ ok: true }); }
      if (M === "POST" && mh[2] === "test") { enqueue(h, "ping", { message: "test" }); return json({ ok: true }); }
    }
    if (rest === "deliveries" && M === "GET") return json({ items: q.log.all() });
    return fail(404, "err.notFound");
  }

  async function checkUrl(u) {
    let url;
    try { url = new URL(String(u ?? "")); } catch { return "err.hookUrl"; }
    if (!["https:", "http:"].includes(url.protocol)) return "err.hookUrl";
    try { await publicAddress(url.hostname); } catch { return "err.hookPrivate"; }
    return null;
  }

  function enqueue(h, event, data) {
    const payload = JSON.stringify({ id: newId(), event, at: new Date().toISOString(), data });
    q.put.run(h.id, event, payload, Date.now(), Date.now());
  }

  /** After a write of the books: its events to every webhook that listens to them. */
  function afterWrite(out) {
    if (!out.events?.length) return;
    const hooks = store.list("webhooks").filter((h) => h.active);
    for (const ev of out.events) for (const h of hooks) if (h.events.includes(ev.event)) enqueue(h, ev.event, ev.data);
  }

  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      for (const r of q.due.all(Date.now())) {
        const h = store.get("webhooks", r.hook_id);
        if (!h) { q.done.run("failed", Date.now(), 0, "webhook removed", r.id); continue; }
        const ts = Math.floor(Date.now() / 1000);
        const sig = createHmac("sha256", box.open(h.secret)).update(`${ts}.${r.body}`).digest("hex");
        let code = 0, text = "";
        try {
          const url = new URL(h.url);
          await publicAddress(url.hostname);
          const res = await fetch(h.url, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json", "User-Agent": "IAMS-Webhooks", "X-IAMS-Event": r.event, "X-IAMS-Timestamp": String(ts), "X-IAMS-Signature": `sha256=${sig}` }, body: r.body });
          code = res.status;
          text = (await res.text().catch(() => "")).slice(0, 200);
        } catch (e) { text = String(e?.message ?? e).slice(0, 200); }
        if (code >= 200 && code < 300) q.done.run("sent", Date.now(), code, text, r.id);
        else if (Date.now() - r.created_at > 48 * 3600e3 || (code >= 400 && code < 500 && code !== 408 && code !== 429)) q.done.run("failed", Date.now(), code, text, r.id);
        else q.retry.run(Date.now() + RETRY_MIN[Math.min(r.attempts, RETRY_MIN.length - 1)] * 60e3, code, text, r.id);
      }
    } finally { running = false; }
  }

  return { bearer, session, afterWrite, start: () => setInterval(() => void tick(), 10e3), tick };
}

/** How a receiver checks a delivery: HMAC-SHA256 of "<timestamp>.<body>" with the webhook's secret. */
export const verifySignature = (secret, ts, raw, header) => header === `sha256=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}`;
