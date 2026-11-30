// SMTP delivery, two ways:
//   deliver()      straight to the recipient's mail server: MX lookup, port 25, EHLO, STARTTLS when offered
//                  (opportunistic, as between mail servers), MAIL FROM / RCPT TO / DATA;
//   deliverRelay() through the provider's submission server: port 587 with STARTTLS or 465 with TLS,
//                  the certificate checked, AUTH PLAIN.
// One message, one recipient per call; the queue (mail.js) decides about retries.
import { connect as tcpConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { domainOf } from "./message.js";

class Reply {
  constructor(code, lines) { this.code = code; this.lines = lines; }
  get text() { return this.lines.join(" ").slice(0, 500); }
}
export class SmtpError extends Error {
  constructor(code, text) { super(text); this.code = code; }
}

/** A line-based conversation over one socket; the socket can be swapped for its TLS upgrade. */
class Conn {
  constructor(sock, timeoutMs) {
    this.sock = sock; this.timeoutMs = timeoutMs; this.buf = ""; this.lines = []; this.waiter = null; this.closed = null;
    this.onData = (b) => {
      this.buf += b.toString("latin1");
      let i;
      while ((i = this.buf.indexOf("\n")) !== -1) { this.lines.push(this.buf.slice(0, i).replace(/\r$/, "")); this.buf = this.buf.slice(i + 1); }
      this.wake();
    };
    this.onEnd = () => { this.closed ??= new Error("connection closed"); this.wake(); };
    this.onError = (e) => { this.closed = e; this.wake(); };
    this.attach();
  }
  attach() { this.sock.on("data", this.onData); this.sock.on("end", this.onEnd); this.sock.on("close", this.onEnd); this.sock.on("error", this.onError); }
  detach() { this.sock.off("data", this.onData); this.sock.off("end", this.onEnd); this.sock.off("close", this.onEnd); this.sock.off("error", this.onError); }
  wake() { const w = this.waiter; this.waiter = null; w?.(); }
  async line() {
    const deadline = Date.now() + this.timeoutMs;
    while (!this.lines.length) {
      if (this.closed) throw this.closed;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error("timeout");
      await new Promise((res) => { const t = setTimeout(res, left); this.waiter = () => { clearTimeout(t); res(); }; });
    }
    return this.lines.shift();
  }
  /** One reply, multi-line ("250-…" … "250 …") joined. */
  async reply() {
    const out = [];
    for (;;) {
      const l = await this.line();
      const code = Number(l.slice(0, 3));
      if (!Number.isInteger(code) || code < 200 || code > 599) throw new Error(`bad reply: ${l.slice(0, 80)}`);
      out.push(l.slice(4));
      if (l[3] !== "-") return new Reply(code, out);
    }
  }
  write(s) { this.sock.write(s, "latin1"); }
  async cmd(line, ok = (c) => c >= 200 && c < 300) {
    this.write(line + "\r\n");
    const r = await this.reply();
    if (!ok(r.code)) throw new SmtpError(r.code, r.text);
    return r;
  }
  /** Upgrades the socket to TLS (after "220 Ready to start TLS"). Data listeners must be off during the handshake. */
  async upgrade(servername, verify) {
    this.detach();
    const tls = tlsConnect({ socket: this.sock, servername, rejectUnauthorized: verify });
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error("tls timeout")), this.timeoutMs);
      tls.once("secureConnect", () => { clearTimeout(t); res(); });
      tls.once("error", (e) => { clearTimeout(t); rej(e); });
    });
    this.sock = tls; this.buf = ""; this.lines = [];
    this.attach();
  }
  close() { this.detach(); this.sock.destroy(); }
}

/** Lines of DATA: a leading dot doubled (RFC 5321 4.5.2), the terminating dot after. */
export function dotStuff(data) {
  const body = data.endsWith("\r\n") ? data : data + "\r\n";
  return body.replace(/(^|\r\n)\./g, "$1..") + ".\r\n";
}
const offers = (r, ext) => r.lines.some((l) => l.toUpperCase().split(" ")[0] === ext);
const hasNonAscii = (s) => /[^\x00-\x7f]/.test(s);

async function transaction(conn, d, ehlo) {
  const utf8 = hasNonAscii(d.from) || hasNonAscii(d.to);
  if (utf8 && !offers(ehlo, "SMTPUTF8")) throw new SmtpError(553, "the server takes no non-ASCII addresses (SMTPUTF8)");
  const size = offers(ehlo, "SIZE") ? ` SIZE=${Buffer.byteLength(d.data)}` : "";
  await conn.cmd(`MAIL FROM:<${d.from}>${size}${utf8 ? " SMTPUTF8" : ""}`);
  await conn.cmd(`RCPT TO:<${d.to}>`);
  await conn.cmd("DATA", (c) => c === 354);
  conn.write(dotStuff(d.data));
  const done = await conn.reply();
  if (done.code < 200 || done.code >= 300) throw new SmtpError(done.code, done.text);
  try { conn.write("QUIT\r\n"); } catch { /* accepted already */ }
  return done;
}

async function viaHost(conn, host, d, starttls) {
  const greet = await conn.reply();
  if (greet.code !== 220) throw new SmtpError(greet.code, greet.text);
  let ehlo = await conn.cmd(`EHLO ${d.helo}`);
  let tls = false;
  if (starttls && offers(ehlo, "STARTTLS")) {
    await conn.cmd("STARTTLS", (c) => c === 220);
    // Opportunistic TLS between mail servers: the certificate is not checked (RFC 3207 / 7435 common practice).
    await conn.upgrade(host, false);
    tls = true;
    ehlo = await conn.cmd(`EHLO ${d.helo}`);
  }
  const done = await transaction(conn, d, ehlo);
  return { code: done.code, text: done.text, tls };
}

/** Delivers one message: tries the MX hosts (their IPv4 addresses) in order until one answers. */
export async function deliver(d, o) {
  const port = o.port ?? 25;
  const timeoutMs = o.timeoutMs ?? 30000;
  const open = o.connect ?? ((ip, p) => tcpConnect({ host: ip, port: p }));
  const domain = domainOf(d.to);
  let hosts;
  try {
    hosts = await o.resolver.mx(domain);
    if (!hosts.length) hosts = [domain]; // no MX: the domain itself is the mail host (RFC 5321 5.1)
  } catch (e) {
    return { ok: false, permanent: false, host: null, code: 0, text: `dns: ${String(e).slice(0, 200)}` };
  }
  let last = { ok: false, permanent: true, host: null, code: 0, text: `no mail server for ${domain}` };
  for (const host of hosts.slice(0, 5)) {
    let ips;
    try { ips = await o.resolver.a(host); } catch (e) { last = { ok: false, permanent: false, host, code: 0, text: `dns: ${String(e).slice(0, 200)}` }; continue; }
    for (const ip of ips.slice(0, 2)) {
      let conn = null;
      try {
        conn = new Conn(open(ip, port), timeoutMs);
        const r = await viaHost(conn, host, d, o.starttls ?? true);
        return { ok: true, host, ...r };
      } catch (e) {
        if (e instanceof SmtpError) {
          // 5xx: this recipient is refused for good, other hosts of the domain would say the same.
          if (e.code >= 500) return { ok: false, permanent: true, host, code: e.code, text: e.message };
          last = { ok: false, permanent: false, host, code: e.code, text: e.message };
        } else last = { ok: false, permanent: false, host, code: 0, text: String(e?.message ?? e).slice(0, 200) };
      } finally { conn?.close(); }
    }
  }
  return last;
}

/** Delivers one message through a submission server with a login. */
export async function deliverRelay(d, r) {
  const timeoutMs = r.timeoutMs ?? 30000;
  let conn = null;
  try {
    const sock = r.secure
      ? tlsConnect({ host: r.host, port: r.port, servername: r.host, rejectUnauthorized: r.verify !== false })
      : (r.connect ?? ((h, p) => tcpConnect({ host: h, port: p })))(r.host, r.port);
    conn = new Conn(sock, timeoutMs);
    const greet = await conn.reply();
    if (greet.code !== 220) throw new SmtpError(greet.code, greet.text);
    let ehlo = await conn.cmd(`EHLO ${d.helo}`);
    let tls = !!r.secure;
    if (!r.secure) {
      if (!offers(ehlo, "STARTTLS")) {
        if (r.requireTls !== false) throw new SmtpError(530, "the relay offers no STARTTLS");
      } else {
        await conn.cmd("STARTTLS", (c) => c === 220);
        await conn.upgrade(r.host, r.verify !== false);
        tls = true;
        ehlo = await conn.cmd(`EHLO ${d.helo}`);
      }
    }
    if (r.user) await conn.cmd(`AUTH PLAIN ${Buffer.from(`\0${r.user}\0${r.pass ?? ""}`).toString("base64")}`, (c) => c === 235);
    const done = await transaction(conn, d, ehlo);
    return { ok: true, host: r.host, code: done.code, text: done.text, tls };
  } catch (e) {
    if (e instanceof SmtpError) return { ok: false, permanent: e.code >= 500 && e.code !== 530 && e.code !== 535, host: r.host, code: e.code, text: e.message };
    return { ok: false, permanent: false, host: r.host, code: 0, text: String(e?.message ?? e).slice(0, 200) };
  } finally { conn?.close(); }
}
