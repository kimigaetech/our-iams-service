// Class tree helpers shared by the server, the browser core and the pages.

export function index(classes) {
  const byId = new Map(classes.map((c) => [c.id, c]));
  const kids = new Map();
  for (const c of classes) {
    const k = c.parent ?? null;
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k).push(c);
  }
  for (const list of kids.values()) list.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  return { byId, kids };
}

/** Root → class chain. */
export function pathOf(classes, id, ix = index(classes)) {
  const out = [];
  let c = ix.byId.get(id);
  const seen = new Set();
  while (c && !seen.has(c.id)) { seen.add(c.id); out.unshift(c); c = ix.byId.get(c.parent); }
  return out;
}

/** The class and every class below it. */
export function subtree(classes, id, ix = index(classes)) {
  const out = new Set();
  const walk = (x) => { out.add(x); for (const k of ix.kids.get(x) ?? []) walk(k.id); };
  walk(id);
  return out;
}

/** Fields of a class with those inherited from its parents; a nested class may redefine a key. */
export function fieldsOf(classes, id, ix = index(classes)) {
  const map = new Map();
  for (const c of pathOf(classes, id, ix)) for (const f of c.fields ?? []) map.set(f.key, { ...f, from: c.id });
  return [...map.values()];
}

/** Closest "example" text up the tree: placeholders follow the class the user is working in. */
export function exampleOf(classes, id, ix = index(classes)) {
  const p = pathOf(classes, id, ix);
  for (let i = p.length - 1; i >= 0; i--) if (p[i].example) return p[i].example;
  return null;
}

/** Closest service interval up the chain: model → class → parents. */
export function serviceDaysOf(classes, model, fallback, ix = index(classes)) {
  if (model?.serviceDays) return model.serviceDays;
  const p = pathOf(classes, model?.classId, ix);
  for (let i = p.length - 1; i >= 0; i--) if (p[i].serviceDays) return p[i].serviceDays;
  return fallback;
}

/**
 * Dashboard tiles by the "remainder" rule: top-level classes by default; a pinned class of any depth gets
 * its own tile and its nearest shown ancestor counts the rest (itself minus pinned descendants).
 * Returns [{ cls, ids:Set, remainder:boolean, rest:[classes not pinned directly under it] }].
 */
export function tiles(classes) {
  const ix = index(classes);
  // In tree order: a pinned subclass follows its ancestor's tile.
  const shown = [];
  const dfs = (parent) => { for (const c of ix.kids.get(parent) ?? []) { if (!c.parent || c.pinned) shown.push(c); dfs(c.id); } };
  dfs(null);
  const shownIds = new Set(shown.map((c) => c.id));
  const out = [];
  for (const cls of shown) {
    const ids = new Set();
    let cut = false;
    const walk = (id) => {
      ids.add(id);
      for (const k of ix.kids.get(id) ?? []) {
        if (shownIds.has(k.id)) { cut = true; continue; }
        walk(k.id);
      }
    };
    walk(cls.id);
    const rest = (ix.kids.get(cls.id) ?? []).filter((k) => !shownIds.has(k.id));
    out.push({ cls, ids, remainder: cut, rest });
  }
  return out;
}
