// A consistent copy of the platform while it runs: the center, the register of each cell and the database of every
// organization (VACUUM INTO), and an archive of the photos. One folder per run: DATA_DIR/backups/<stamp>/.
//   bun scripts/backup.js [--keep 14] [--to DIR]
// The encryption key (DATA_DIR/secret.key or SECRET_KEY) is NOT copied: keep it apart from the backups, without
// it the sealed secrets (provider keys, authenticator secrets, OAuth and SMTP secrets) cannot be read back.
import { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, rmSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const DATA = process.env.DATA_DIR || "data";
const OUT = arg("to", join(DATA, "backups"));
const KEEP = Number(arg("keep", 14));
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13);
const dest = join(OUT, stamp);

/** Every SQLite file of the platform, relative to DATA_DIR. */
function databases() {
  const out = [];
  for (const f of ["center.sqlite", "cell-mail.sqlite"]) if (existsSync(join(DATA, f))) out.push(f);
  const cells = join(DATA, "cells");
  if (existsSync(cells)) for (const c of readdirSync(cells)) {
    if (existsSync(join(cells, c, "cell.sqlite"))) out.push(join("cells", c, "cell.sqlite"));
    const orgs = join(cells, c, "orgs");
    if (existsSync(orgs)) for (const o of readdirSync(orgs)) if (existsSync(join(orgs, o, "iams.sqlite"))) out.push(join("cells", c, "orgs", o, "iams.sqlite"));
  }
  return out;
}

let bytes = 0;
const list = databases();
for (const rel of list) {
  const to = join(dest, rel);
  mkdirSync(dirname(to), { recursive: true });
  const db = new Database(join(DATA, rel), { readonly: true });
  db.exec(`VACUUM INTO '${to.replace(/'/g, "''")}'`);
  db.close();
  bytes += statSync(to).size;
}
if (existsSync(join(DATA, "cells"))) {
  const tar = join(dest, "files.tar");
  // GNU tar on Windows reads "C:" as a remote host without --force-local.
  const p = Bun.spawnSync(["tar", ...(process.platform === "win32" ? ["--force-local"] : []), "-cf", tar, "--exclude=*.sqlite*", "--exclude=export-*", "-C", DATA, "cells"]);
  if (p.exitCode !== 0) { console.error(String(p.stderr)); process.exit(1); }
  bytes += statSync(tar).size;
}

// Old copies out: the newest KEEP stay.
const runs = readdirSync(OUT).filter((f) => /^\d{8}-\d{4}$/.test(f)).sort().reverse();
for (const f of runs.slice(KEEP)) rmSync(join(OUT, f), { recursive: true, force: true });
console.log(`backup: ${dest} · ${list.length} databases · ${(bytes / 1048576).toFixed(1)} MB`);
