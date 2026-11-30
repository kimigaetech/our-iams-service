// A cell: the organizations of one region on one server — their databases, photos, sign-ins and backups stay
// here. The center talks to a cell through commands: in the same process when the cell is local, over HTTP
// signed with the cell's key when it is another server (POST /cell/v1/<command>).
//   create  a new organization (books, owner, sample data)   ent     what its plan allows and its status
//   usage   counts against the limits                        export  a tar of its folder (move, backup)
//   import  a tar from another cell                            drop    delete it for good
import { join } from "node:path";
import { mkdirSync, rmSync, existsSync, readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { Database } from "bun:sqlite";
import { openOrg } from "./org.js";
import { json, fail } from "./http.js";
import { hmacHex, sameText } from "./secrets.js";

const IDLE_MS = 30 * 60e3;
const ID_RE = /^[a-z0-9]{6,40}$/i;

export function makeCell({ id, region, dir, origin, mail, box, secret, platformUrl }) {
  mkdirSync(join(dir, "orgs"), { recursive: true });
  const reg = new Database(join(dir, "cell.sqlite"), { create: true, strict: true });
  reg.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS orgs(id TEXT PRIMARY KEY, n INTEGER NOT NULL UNIQUE, created_at INTEGER NOT NULL)");
  const open = new Map(); // id → org

  const rowById = (oid) => reg.query("SELECT * FROM orgs WHERE id = ?").get(oid);
  const rowByN = (n) => reg.query("SELECT * FROM orgs WHERE n = ?").get(n);
  function get(oid) {
    if (open.has(oid)) return open.get(oid);
    const r = rowById(oid);
    if (!r) return null;
    const o = openOrg({ id: r.id, n: r.n, dir: join(dir, "orgs", r.id), origin, mail, box, cellSecret: secret, platformUrl });
    open.set(oid, o);
    return o;
  }
  const byN = (n) => { const r = rowByN(Number(n)); return r ? get(r.id) : null; };
  /** A folder that may still be held open (Windows keeps a closed SQLite file busy for a moment): retried hourly. */
  const trash = new Set();
  function removeLater(path) {
    try { rmSync(path, { recursive: true, force: true }); trash.delete(path); }
    catch { trash.add(path); }
  }
  function close(oid) { const o = open.get(oid); if (o) { o.close(); open.delete(oid); } }

  const commands = {
    async create({ id: oid, n, name, preset, currency, lang, owner, sample, ent }) {
      if (!ID_RE.test(oid)) throw new Error("bad id");
      if (rowById(oid)) return { ok: true, existed: true };
      reg.query("INSERT INTO orgs(id, n, created_at) VALUES (?, ?, ?)").run(oid, Number(n), Date.now());
      const o = get(oid);
      if (ent) o.setEnt(ent);
      await o.init({ name, preset, currency, lang, owner, sample });
      return { ok: true };
    },
    async ent({ id: oid, ent }) { const o = get(oid); if (!o) throw new Error("no org"); o.setEnt(ent); return { ok: true }; },
    async usage({ id: oid }) {
      const o = get(oid);
      if (!o) throw new Error("no org");
      return { usage: o.usage(), supportUntil: o.supportUntil(), dbBytes: o.dbBytes() };
    },
    async usageAll() {
      const out = {};
      for (const r of reg.query("SELECT id FROM orgs").all()) { const o = get(r.id); out[r.id] = { usage: o.usage(), supportUntil: o.supportUntil() }; if (!o.idleFor || o.idleFor() > IDLE_MS) close(r.id); }
      return out;
    },
    async drop({ id: oid }) {
      close(oid);
      reg.query("DELETE FROM orgs WHERE id = ?").run(oid);
      removeLater(join(dir, "orgs", oid));
      return { ok: true };
    },
    async info() { return { id, region, orgs: reg.query("SELECT count(*) n FROM orgs").get().n, open: open.size }; },
  };

  /** A tar of the organization's folder: a consistent copy of the database and its photos. */
  async function exportOrg(oid) {
    const o = get(oid);
    if (!o) throw new Error("no org");
    const tmp = join(dir, `export-${oid}.sqlite`);
    rmSync(tmp, { force: true });
    o.db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const entries = [["iams.sqlite", readFileSync(tmp)]];
    rmSync(tmp, { force: true });
    const fdir = join(dir, "orgs", oid, "files");
    if (existsSync(fdir)) for (const f of readdirSync(fdir)) if (statSync(join(fdir, f)).isFile()) entries.push([`files/${f}`, readFileSync(join(fdir, f))]);
    return tarPack(entries);
  }
  async function importOrg(oid, n, bytes) {
    if (!ID_RE.test(oid)) throw new Error("bad id");
    if (rowById(oid)) throw new Error("exists");
    const target = join(dir, "orgs", oid);
    mkdirSync(join(target, "files"), { recursive: true });
    for (const [name, data] of tarUnpack(bytes)) {
      if (!/^(iams\.sqlite|files\/[\w.-]+)$/.test(name)) continue;
      writeFileSync(join(target, name), data);
    }
    reg.query("INSERT INTO orgs(id, n, created_at) VALUES (?, ?, ?)").run(oid, Number(n), Date.now());
    return { ok: true };
  }

  /** /o/<n>/api/… of an organization of this cell. */
  async function handle(req, url, server, n, rest) {
    const o = byN(n);
    if (!o) return fail(404, "err.orgNotFound");
    return o.api(req, url, server, rest);
  }

  /** POST /cell/v1/<command> from the center, signed with the cell's key. */
  async function remote(req, url) {
    const cmd = url.pathname.slice("/cell/v1/".length);
    const raw = new Uint8Array(await req.arrayBuffer());
    const ts = Number(req.headers.get("x-cell-time") || 0);
    if (Math.abs(Date.now() - ts) > 300e3) return fail(401, "err.cellTime");
    const digest = new Bun.CryptoHasher("sha256").update(raw).digest("hex");
    if (!sameText(hmacHex(secret, `${ts}\n${cmd}\n${digest}`), req.headers.get("x-cell-sign") ?? "")) return fail(401, "err.cellSign");
    try {
      if (cmd === "export") return new Response(await exportOrg(url.searchParams.get("id")), { headers: { "Content-Type": "application/x-tar" } });
      if (cmd === "import") return json(await importOrg(url.searchParams.get("id"), url.searchParams.get("n"), raw));
      if (cmd === "config") { const b = JSON.parse(new TextDecoder().decode(raw)); if (b.mail && mail.setConf) mail.setConf(b.mail); return json({ ok: true }); }
      if (!commands[cmd]) return fail(404, "err.notFound");
      return json(await commands[cmd](JSON.parse(new TextDecoder().decode(raw) || "{}")));
    } catch (e) {
      return fail(400, "err.cell", { message: String(e.message ?? e) });
    }
  }

  async function hourly() {
    for (const p of [...trash]) removeLater(p);
    for (const r of reg.query("SELECT id FROM orgs").all()) {
      const o = get(r.id);
      await o.hourly();
      if (o.idleFor() > IDLE_MS) close(r.id);
    }
  }
  const tick = () => { for (const o of open.values()) void o.tick().catch?.(() => {}); };

  return {
    id, region, local: true, ...commands, export: exportOrg, import: importOrg,
    get, byN, handle, remote, hourly, tick, closeAll: () => { for (const k of [...open.keys()]) close(k); },
  };
}

/** The same commands on another server. */
export function remoteCell({ id, region, url, secret }) {
  async function call(cmd, payload, { query = "", raw } = {}) {
    const bytes = raw ?? new TextEncoder().encode(JSON.stringify(payload ?? {}));
    const ts = Date.now();
    const digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
    const r = await fetch(`${url.replace(/\/$/, "")}/cell/v1/${cmd}${query}`, {
      method: "POST", body: bytes,
      headers: { "Content-Type": raw ? "application/x-tar" : "application/json", "X-Cell-Time": String(ts), "X-Cell-Sign": hmacHex(secret, `${ts}\n${cmd}\n${digest}`) },
      signal: AbortSignal.timeout(60e3),
    });
    if (!r.ok) throw new Error(`cell ${id}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    return cmd === "export" ? new Uint8Array(await r.arrayBuffer()) : r.json();
  }
  return {
    id, region, local: false, url,
    create: (b) => call("create", b), ent: (b) => call("ent", b), usage: (b) => call("usage", b), usageAll: () => call("usageAll", {}),
    drop: (b) => call("drop", b), info: () => call("info", {}), config: (b) => call("config", b),
    export: (oid) => call("export", null, { query: `?id=${encodeURIComponent(oid)}`, raw: new Uint8Array(0) }),
    import: (oid, n, bytes) => call("import", null, { query: `?id=${encodeURIComponent(oid)}&n=${n}`, raw: bytes }),
  };
}

// ---------- tar (ustar), enough for one folder of plain files ----------
export function tarPack(entries) {
  const enc = new TextEncoder();
  const parts = [];
  for (const [name, data] of entries) {
    const hdr = new Uint8Array(512);
    const put = (s, off, len) => hdr.set(enc.encode(s).subarray(0, len), off);
    put(name, 0, 100);
    put("0000644\0", 100, 8); put("0000000\0", 108, 8); put("0000000\0", 116, 8);
    put(`${data.length.toString(8).padStart(11, "0")}\0`, 124, 12);
    put(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, "0")}\0`, 136, 12);
    put("        ", 148, 8); put("0", 156, 1); put("ustar\0", 257, 6); put("00", 263, 2);
    let sum = 0;
    for (const b of hdr) sum += b;
    put(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8);
    parts.push(hdr, data, new Uint8Array((512 - (data.length % 512)) % 512));
  }
  parts.push(new Uint8Array(1024));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}
export function tarUnpack(bytes) {
  const dec = new TextDecoder();
  const out = [];
  let off = 0;
  while (off + 512 <= bytes.length) {
    const hdr = bytes.subarray(off, off + 512);
    if (hdr.every((b) => b === 0)) break;
    const name = dec.decode(hdr.subarray(0, 100)).replace(/\0.*$/s, "");
    const size = parseInt(dec.decode(hdr.subarray(124, 136)).replace(/\0.*$/s, "").trim() || "0", 8);
    out.push([name, bytes.slice(off + 512, off + 512 + size)]);
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
