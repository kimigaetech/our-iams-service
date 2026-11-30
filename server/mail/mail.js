// The outgoing mail of the instance: settings (config key "mail"), the sealed DKIM key, a DNS check of the
// records the sender needs, and the queue with retries.
//   mode "log"     nothing leaves the server: messages are kept for the admin's mail log (development, tests)
//   mode "direct"  straight to the recipients' mail servers, signed with DKIM (needs SPF, DKIM, A, PTR, port 25)
//   mode "relay"   through the provider's SMTP server with a login (simplest to run)
import { dkimRecord, dkimSign, newDkimKey } from "./dkim.js";
import { buildMessage, textOf } from "./message.js";
import { deliver, deliverRelay } from "./smtp.js";

export const MAIL_MODES = ["log", "direct", "relay"];
export const DEFAULT_MAIL = {
  mode: "log", fromLocal: "noreply", fromName: "", domain: "", selector: "iams1", helo: "", ip: "",
  relay: { host: "", port: 587, secure: false, user: "", pass: "" },
  dkim: "", dkimPub: "",
};

const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** The field that fails its rule, or null. */
export function mailProblem(c) {
  if (!MAIL_MODES.includes(c.mode)) return "mode";
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(c.fromLocal)) return "fromLocal";
  if (c.domain && !HOST.test(c.domain)) return "domain";
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(c.selector)) return "selector";
  if (c.helo && !HOST.test(c.helo)) return "helo";
  if (c.ip && !IPV4.test(c.ip)) return "ip";
  if (c.fromName.length > 80 || /[\r\n<>"]/.test(c.fromName)) return "fromName";
  if (c.mode === "relay" && (!HOST.test(c.relay.host ?? "") || !(c.relay.port > 0 && c.relay.port < 65536))) return "relay";
  return null;
}

/** Retry after n failures (minutes); past MAX_AGE a message fails for good. */
const RETRY_MIN = [1, 5, 15, 30, 60, 120, 240, 480, 720];
const MAX_AGE = 48 * 3600e3;

export function makeMail({ db, config, box, appHost, resolver, checkResolver, send, now = Date.now }) {
  const conf = () => {
    const c = config.get("mail", DEFAULT_MAIL);
    c.relay = { ...DEFAULT_MAIL.relay, ...(c.relay ?? {}) };
    return c;
  };
  const effective = (c = conf()) => {
    const domain = c.domain || appHost;
    return { ...c, domain, helo: c.helo || `mail.${domain}`, from: `${c.fromLocal}@${domain}` };
  };
  const q = {
    put: db.query("INSERT INTO mail_queue(kind, to_addr, from_addr, helo, subject, data, status, next_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    due: db.query("SELECT * FROM mail_queue WHERE status = 'queued' AND next_at <= ? ORDER BY next_at LIMIT 10"),
    done: db.query("UPDATE mail_queue SET status = ?, attempts = attempts + 1, done_at = ?, host = ?, last_code = ?, last_text = ?, data = CASE WHEN ? = 'sent' THEN '' ELSE data END WHERE id = ?"),
    retry: db.query("UPDATE mail_queue SET attempts = attempts + 1, next_at = ?, host = ?, last_code = ?, last_text = ? WHERE id = ?"),
    recent: db.query("SELECT id, kind, to_addr, subject, status, attempts, created_at, done_at, host, last_code, last_text, CASE WHEN status = 'logged' THEN data ELSE '' END AS data FROM mail_queue ORDER BY id DESC LIMIT ?"),
    purge: db.query("DELETE FROM mail_queue WHERE status != 'queued' AND created_at < ?"),
  };
  const sendOne = send ?? ((d, c) => (c.mode === "relay"
    ? deliverRelay(d, { ...c.relay, pass: box.open(c.relay.pass) })
    : deliver(d, { resolver })));

  let running = null, timer = null;
  async function pass() {
    const c = effective();
    if (c.mode === "log") return;
    const rows = q.due.all(now());
    for (const r of rows) {
      let res;
      try { res = await sendOne({ from: r.from_addr, to: r.to_addr, data: r.data, helo: r.helo }, c); }
      catch (e) { res = { ok: false, permanent: false, host: null, code: 0, text: String(e).slice(0, 200) }; }
      const t = now();
      if (res.ok) q.done.run("sent", t, res.host, res.code, res.text + (res.tls ? " [tls]" : ""), "sent", r.id);
      else if (res.permanent || t - r.created_at > MAX_AGE) q.done.run("failed", t, res.host, res.code, res.text, "failed", r.id);
      else q.retry.run(t + RETRY_MIN[Math.min(r.attempts, RETRY_MIN.length - 1)] * 60e3, res.host, res.code, res.text, r.id);
    }
  }
  const tick = () => (running ??= pass().finally(() => { running = null; }));

  return {
    conf, effective, problem: mailProblem,
    /** Saves settings; secrets left empty keep their sealed values. */
    save(patch) {
      const c = conf();
      const next = { ...c, ...patch, relay: { ...c.relay, ...(patch.relay ?? {}) }, dkim: c.dkim, dkimPub: c.dkimPub };
      next.relay.port = Number(next.relay.port) || 587;
      next.relay.secure = !!next.relay.secure;
      next.relay.pass = patch.relay?.pass ? box.seal(patch.relay.pass) : c.relay.pass;
      const bad = mailProblem(next);
      if (bad) return { error: bad };
      config.set("mail", next);
      return { ok: true };
    },
    newKey() {
      const k = newDkimKey();
      config.set("mail", { ...conf(), dkim: box.seal(k.privateKey), dkimPub: k.publicB64 });
      return k.publicB64;
    },
    /** Queues one message. In "log" mode it is kept with its body so the admin can read it. */
    enqueue(kind, to, m) {
      const c = effective();
      const msg = buildMessage({ ...m, to, from: { address: c.from, name: c.fromName || m.fromName || "" }, idDomain: c.domain, date: new Date(now()) });
      const key = c.dkim ? box.open(c.dkim) : "";
      const data = key ? dkimSign(msg, { domain: c.domain, selector: c.selector, privateKey: key }, now()) : msg;
      q.put.run(kind, to, c.from, c.helo, m.subject, data, c.mode === "log" ? "logged" : "queued", now(), now());
      if (c.mode === "log") console.log(`mail (log) → ${to}: ${m.subject}`);
      else queueMicrotask(() => void tick());
      return true;
    },
    recent: (limit = 50) => q.recent.all(limit).map((r) => ({ ...r, text: r.data ? textOf(r.data) : "", data: undefined })),
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => { void tick(); q.purge.run(now() - 30 * 86400e3); }, 30e3);
      void tick();
    },
    stop() { clearInterval(timer); timer = null; },
    /** The records the sender needs, checked live (direct mode needs all but DMARC; relay needs SPF of the provider). */
    async checkDns() {
      const c = effective();
      const r = checkResolver ?? resolver;
      const safe = async (f) => { try { return await f(); } catch (e) { return [`(${e?.code ?? e})`]; } };
      const ip = c.ip || "<IP>";
      const spf = (await safe(() => r.txt(c.domain))).filter((t) => /^v=spf1(\s|$)/i.test(t));
      const spfOk = !!c.ip && spf.length === 1 && spf[0].toLowerCase().split(/\s+/).some((x) => x === `ip4:${c.ip}` || x === `+ip4:${c.ip}` || x === `ip4:${c.ip}/32`);
      const dkimName = `${c.selector}._domainkey.${c.domain}`;
      const dkim = (await safe(() => r.txt(dkimName))).reduce((out, s) => {
        if (out.length && !/^v=/i.test(s.trim()) && !s.startsWith("(")) out[out.length - 1] += s; else out.push(s);
        return out;
      }, []);
      const dmarc = (await safe(() => r.txt(`_dmarc.${c.domain}`))).filter((t) => /^v=DMARC1/i.test(t));
      const a = await safe(() => r.a(c.helo));
      const ptr = c.ip ? await safe(() => r.ptr(c.ip)) : [];
      return [
        { key: "spf", name: c.domain, type: "TXT", expected: `v=spf1 ip4:${ip} -all`, found: spf, ok: spfOk },
        { key: "dkim", name: dkimName, type: "TXT", expected: c.dkimPub ? dkimRecord(c.dkimPub) : "—", found: dkim, ok: !!c.dkimPub && dkim.some((t) => t.replace(/\s+/g, "").includes(`p=${c.dkimPub}`)) },
        { key: "dmarc", name: `_dmarc.${c.domain}`, type: "TXT", expected: `v=DMARC1; p=none; rua=mailto:postmaster@${c.domain}`, found: dmarc, ok: dmarc.length === 1, optional: true },
        { key: "a", name: c.helo, type: "A", expected: ip, found: a, ok: !!c.ip && a.includes(c.ip) },
        { key: "ptr", name: c.ip || "<IP>", type: "PTR", expected: c.helo, found: ptr, ok: ptr.includes(c.helo) },
      ];
    },
  };
}
