// SQLite (bun:sqlite): accounts, sessions, tokens, mail, support and instance settings in tables; the
// documents of the books (classes, models, units, operations…) in one table `docs`, cached in memory.
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users(
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'staff',            -- admin | staff | root (ADMIN.env)
    login TEXT UNIQUE,                             -- the nickname: lowercase, signs in with it
    email TEXT UNIQUE,                             -- optional unless sign-up requires it
    tg_id TEXT UNIQUE, tg_name TEXT,               -- a linked Telegram account
    name TEXT NOT NULL, pass TEXT NOT NULL DEFAULT '', lang TEXT,
    email_verified_at INTEGER,
    twofa TEXT NOT NULL DEFAULT '',                -- '' | email | telegram | totp
    totp TEXT NOT NULL DEFAULT '', totp_step INTEGER NOT NULL DEFAULT 0, -- sealed TOTP secret, the last step used
    recovery TEXT NOT NULL DEFAULT '[]',           -- hashes of unused recovery codes
    created_by TEXT, created_at INTEGER NOT NULL, last_seen INTEGER, disabled INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions(
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    method TEXT NOT NULL DEFAULT 'password', strong INTEGER NOT NULL DEFAULT 0, ip TEXT, ua TEXT, last_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
  -- One-time tokens: e-mail confirmation, password reset, invitations, sign-in codes, Telegram links, OAuth state.
  CREATE TABLE IF NOT EXISTS tokens(
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT, data TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, tries INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS tokens_user ON tokens(user_id, kind);
  CREATE TABLE IF NOT EXISTS oauth_links(
    provider TEXT NOT NULL, sub TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT, created_at INTEGER NOT NULL, PRIMARY KEY(provider, sub)
  );
  CREATE TABLE IF NOT EXISTS auth_log(
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id TEXT, login TEXT, event TEXT NOT NULL, ip TEXT, ua TEXT
  );
  CREATE INDEX IF NOT EXISTS auth_log_user ON auth_log(user_id, at);
  CREATE TABLE IF NOT EXISTS docs(
    coll TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(coll, id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS files(
    id TEXT PRIMARY KEY, mime TEXT NOT NULL, w INTEGER, h INTEGER, size INTEGER, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS mail_queue(
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, to_addr TEXT NOT NULL, from_addr TEXT NOT NULL, helo TEXT NOT NULL,
    subject TEXT, data TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL, created_at INTEGER NOT NULL, done_at INTEGER, host TEXT, last_code INTEGER, last_text TEXT
  );
  CREATE INDEX IF NOT EXISTS mail_due ON mail_queue(status, next_at);
  CREATE TABLE IF NOT EXISTS api_tokens(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, perms TEXT NOT NULL DEFAULT '[]',
    created_by TEXT, created_at INTEGER NOT NULL, last_used INTEGER, expires_at INTEGER, revoked_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS hook_queue(
    id INTEGER PRIMARY KEY AUTOINCREMENT, hook_id TEXT NOT NULL, event TEXT NOT NULL, body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL, done_at INTEGER, last_code INTEGER, last_text TEXT
  );
  CREATE INDEX IF NOT EXISTS hook_due ON hook_queue(status, next_at);
  -- Support: a conversation of a person (signed in or not) with the administrators.
  CREATE TABLE IF NOT EXISTS support_threads(
    id TEXT PRIMARY KEY, no INTEGER NOT NULL UNIQUE, user_id TEXT, name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '',
    email TEXT, guest TEXT, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, seen_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS support_messages(
    id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id TEXT NOT NULL REFERENCES support_threads(id) ON DELETE CASCADE,
    side TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL, via TEXT NOT NULL DEFAULT 'site', at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS support_thread ON support_messages(thread_id, id);
  -- Messages the bot posted to the support chat: a reply to one of them goes to its thread.
  CREATE TABLE IF NOT EXISTS tg_posts(chat TEXT NOT NULL, message INTEGER NOT NULL, thread_id TEXT NOT NULL, PRIMARY KEY(chat, message));
`;

export function openDb(file) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file, { create: true, strict: true });
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  return db;
}

/**
 * The document store of the books with a write-through memory cache. `main()` is the one store of this
 * instance: every part of the server takes its store from here.
 */
export function makeStores(db) {
  const cache = new Map(); // coll → Map(id → doc)
  const sel = db.query("SELECT id, data FROM docs WHERE coll = ?");
  const ins = db.query("INSERT INTO docs(coll, id, data) VALUES (?, ?, ?) ON CONFLICT(coll, id) DO UPDATE SET data = excluded.data");
  const delq = db.query("DELETE FROM docs WHERE coll = ? AND id = ?");

  const collOf = (coll) => {
    let c = cache.get(coll);
    if (!c) {
      c = new Map();
      for (const r of sel.all(coll)) c.set(r.id, JSON.parse(r.data));
      cache.set(coll, c);
    }
    return c;
  };

  let depth = 0;
  const store = {
    list: (coll) => [...collOf(coll).values()],
    get: (coll, id) => { const d = collOf(coll).get(id); return d ? structuredClone(d) : null; },
    put: (coll, doc) => { ins.run(coll, doc.id, JSON.stringify(doc)); collOf(coll).set(doc.id, structuredClone(doc)); return doc; },
    del: (coll, id) => { delq.run(coll, id); collOf(coll).delete(id); },
    // Core code awaits only this store inside a transaction, never I/O, so nothing else interleaves.
    async tx(fn) {
      if (depth++) { try { return await fn(); } finally { depth--; } }
      db.exec("BEGIN IMMEDIATE");
      try { const r = await fn(); db.exec("COMMIT"); return r; }
      catch (e) { db.exec("ROLLBACK"); cache.clear(); throw e; }
      finally { depth--; }
    },
  };
  return {
    main: () => store,
    count: (coll) => db.query("SELECT count(*) n FROM docs WHERE coll = ?").get(coll).n,
  };
}

/** Settings of the instance kept by the server (sign-in, mail, Telegram, support): one JSON value per key. */
export function makeConfig(db) {
  const get = db.query("SELECT value FROM config WHERE key = ?");
  const set = db.query("INSERT INTO config(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  return {
    get(key, def) { const r = get.get(key); if (!r) return structuredClone(def); try { return { ...structuredClone(def), ...JSON.parse(r.value) }; } catch { return structuredClone(def); } },
    set(key, value) { set.run(key, JSON.stringify(value)); },
  };
}
