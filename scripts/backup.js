// A consistent copy of the database (VACUUM INTO, safe while the server runs) and an archive of the photos.
//   bun scripts/backup.js [--keep 14] [--to DIR]
// The encryption key (DATA_DIR/secret.key or SECRET_KEY) is NOT copied: keep it apart from the backups, without
// it the sealed secrets (DKIM key, OAuth and SMTP secrets, license keys) cannot be read back.
import { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, rmSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const DATA = process.env.DATA_DIR || "data";
const OUT = arg("to", join(DATA, "backups"));
const KEEP = Number(arg("keep", 14));
mkdirSync(OUT, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13);

const dbFile = join(OUT, `iams-${stamp}.sqlite`);
const db = new Database(join(DATA, "iams.sqlite"), { readonly: true });
db.exec(`VACUUM INTO '${dbFile.replace(/'/g, "''")}'`);
db.close();

let files = null;
if (existsSync(join(DATA, "files"))) {
  files = join(OUT, `files-${stamp}.tar`);
  const p = Bun.spawnSync(["tar", "-cf", files, "-C", DATA, "files"]);
  if (p.exitCode !== 0) { console.error(String(p.stderr)); process.exit(1); }
}

// Old copies out: the newest KEEP of each kind stay.
for (const prefix of ["iams-", "files-"]) {
  const list = readdirSync(OUT).filter((f) => f.startsWith(prefix)).sort().reverse();
  for (const f of list.slice(KEEP)) rmSync(join(OUT, f));
}
const mb = (f) => (statSync(f).size / 1048576).toFixed(1);
console.log(`backup: ${dbFile} (${mb(dbFile)} MB)${files ? `, ${files} (${mb(files)} MB)` : ""}`);
