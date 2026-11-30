// Session state shared by the pages: who is signed in, the reference data of the books, permissions.
import { books } from "./api.js";
import { toast, errText, rates } from "./ui.js";
import { t, L } from "./i18n.js";
import { index, pathOf } from "/shared/tree.js";

export const S = { me: null, boot: null, cfg: null, ix: null, maps: {} };

export async function loadBoot() {
  S.boot = await books("GET", "boot");
  const b = S.boot;
  S.ix = index(b.classes);
  S.maps = {
    cls: new Map(b.classes.map((x) => [x.id, x])),
    mdl: new Map(b.models.map((x) => [x.id, x])),
    site: new Map(b.sites.map((x) => [x.id, x])),
    room: new Map(b.rooms.map((x) => [x.id, x])),
    emp: new Map(b.employees.map((x) => [x.id, x])),
    mem: new Map(b.members.map((x) => [x.id, x])),
  };
  rates.base = b.settings.currency || "GEL";
  return b;
}

export const can = (p) => !!S.boot?.perms?.includes(p);
export const go = (hash) => { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = hash; };

/** Runs an action; on failure shows the reason. Returns the result or undefined. */
export async function act(fn, ok) {
  try { const r = await fn(); if (ok) toast(ok); return r; }
  catch (e) { toast(errText(e), true); return undefined; }
}

export const clsName = (id) => L(S.maps.cls.get(id)?.name) || "—";
export const clsPath = (id) => pathOf(S.boot.classes, id, S.ix).map((c) => L(c.name)).join(" › ");
export const mdlName = (id) => L(S.maps.mdl.get(id)?.name) || "—";
export const siteName = (id) => L(S.maps.site.get(id)?.name) || "—";
export const roomName = (id) => L(S.maps.room.get(id)?.name) || "";
export const empName = (id) => S.maps.emp.get(id)?.name ?? "";
export const siteOptions = (filter = () => true) => S.boot.sites.filter((s) => !s.archived && filter(s)).sort((a, b) => L(a.name).localeCompare(L(b.name))).map((s) => [s.id, `${s.code ? `${s.code} · ` : ""}${L(s.name)}`]);
export const reasonOptions = (kind) => (S.boot.settings.reasons?.[kind] ?? []).map((r) => [r.id, L(r)]);
export const reasonName = (kind, id) => L((S.boot.settings.reasons?.[kind] ?? []).find((r) => r.id === id)) || id || "";
export const myScope = () => S.me?.user?.sites ?? [];
export const inScope = (siteId) => !myScope().length || myScope().includes(siteId);

/** Class options as an indented tree. */
export function classOptions({ empty } = {}) {
  const out = empty ? [["", empty]] : [];
  const walk = (parent, depth) => {
    for (const c of S.ix.kids.get(parent) ?? []) { out.push([c.id, `${" ".repeat(depth)}${L(c.name)}`]); walk(c.id, depth + 1); }
  };
  walk(null, 0);
  return out;
}
export const kindName = (k) => t(`kind.${k}`);
