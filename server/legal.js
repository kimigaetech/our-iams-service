// Legal documents a new platform starts with: terms, privacy policy, data processing agreement, and the addenda
// for clients in the EU and the USA. The team publishes new versions in the console; placeholders like {{name}}
// are filled when a document is shown.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (f) => readFileSync(join(import.meta.dir, "legal", f), "utf8");
const titleOf = (md) => md.match(/^#\s+(.+)$/m)?.[1] ?? "";

export const DEFAULT_LEGAL = [
  ["terms", "base", "terms.md"], ["privacy", "base", "privacy.md"], ["dpa", "base", "dpa.md"],
  ["terms", "eu", "eu.md"], ["terms", "us", "us.md"],
].map(([kind, scope, f]) => { const body = read(f); return { kind, scope, title: titleOf(body), body }; });

/** A document with its placeholders filled; unknown ones stay as they are. */
export const renderLegal = (body, vars) => String(body).replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null && vars[k] !== "" ? String(vars[k]) : m));
