// Proves that a backup can be restored: opens the copy, checks its integrity, counts what is inside.
//   bun scripts/restore-check.js [backup.sqlite]   (the newest in DATA_DIR/backups by default)
import { Database } from "bun:sqlite";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const DATA = process.env.DATA_DIR || "data";
const dir = join(DATA, "backups");
const file = process.argv[2] ?? join(dir, readdirSync(dir).filter((f) => f.startsWith("iams-")).sort().pop() ?? "");
const db = new Database(file, { readonly: true });
const ok = db.query("PRAGMA integrity_check").get();
const n = (sql) => db.query(sql).get().n;
const report = {
  file, integrity: Object.values(ok)[0],
  accounts: n("SELECT count(*) n FROM users WHERE kind != 'root'"),
  units: n("SELECT count(*) n FROM docs WHERE coll = 'units'"), operations: n("SELECT count(*) n FROM docs WHERE coll = 'ops'"),
};
console.log(JSON.stringify(report, null, 2));
process.exit(report.integrity === "ok" ? 0 : 1);
