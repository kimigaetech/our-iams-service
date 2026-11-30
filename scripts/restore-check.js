// Proves that a backup can be restored: opens every database of the copy, checks its integrity, counts what is in
// the center and in the organizations.
//   bun scripts/restore-check.js [DATA_DIR/backups/<stamp>]   (the newest by default)
import { Database } from "bun:sqlite";
import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const DATA = process.env.DATA_DIR || "data";
const root = join(DATA, "backups");
const dir = process.argv[2] ?? join(root, readdirSync(root).filter((f) => /^\d{8}-\d{4}$/.test(f)).sort().pop() ?? "");
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".sqlite") ? [join(d, e.name)] : []));
const report = { dir, databases: 0, broken: [], accounts: 0, organizations: 0, units: 0, invoices: 0, files: existsSync(join(dir, "files.tar")) };
for (const f of walk(dir)) {
  const db = new Database(f, { readonly: true });
  report.databases++;
  if (Object.values(db.query("PRAGMA integrity_check").get())[0] !== "ok") report.broken.push(f);
  const n = (sql) => { try { return db.query(sql).get().n; } catch { return 0; } };
  if (f.endsWith("center.sqlite")) { report.accounts = n("SELECT count(*) n FROM accounts"); report.organizations = n("SELECT count(*) n FROM orgs WHERE status != 'deleted'"); report.invoices = n("SELECT count(*) n FROM invoices"); }
  if (f.endsWith("iams.sqlite")) report.units += n("SELECT count(*) n FROM docs WHERE coll = 'units'");
  db.close();
}
console.log(JSON.stringify(report, null, 2));
process.exit(report.broken.length || !report.databases ? 1 : 0);
