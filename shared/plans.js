// Plans of the service: what an organization may hold and use. The platform team keeps the catalog; an account
// and an organization may each override any part of it. The same rules run on the center (what is shown and
// billed) and in the cell (what a write may grow to).

/** Limits: a number, or null for "no limit". */
export const LIMITS = ["units", "sites", "members", "storageMb", "apiTokens", "webhooks"];
/** Parts of the product a plan may switch off. */
export const FEATURES = ["requests", "it", "import", "map", "floor", "api"];
export const CURRENCIES = ["USD", "EUR", "GEL"];
export const PERIODS = ["m", "y"];
/** Life of an organization: what each status allows. */
export const STATUSES = ["trial", "active", "past_due", "readonly", "suspended", "deleted"];
export const WRITABLE = new Set(["trial", "active", "past_due"]);
/** Share of a limit after which the organization sees a warning. */
export const WARN_AT = 0.8;

const all = (v) => Object.fromEntries(FEATURES.map((f) => [f, v]));

/** The catalog a new installation starts with; prices in minor units (cents, tetri). */
export const DEFAULT_PLANS = [
  {
    id: "start", sort: 1, public: true, trialDays: 14,
    name: { en: "Start", ru: "Старт", ka: "სტარტი" },
    text: { en: "One store or a small warehouse", ru: "Один магазин или небольшой склад", ka: "ერთი მაღაზია ან მცირე საწყობი" },
    prices: { USD: { m: 1900, y: 19000 }, EUR: { m: 1800, y: 18000 }, GEL: { m: 4900, y: 49000 } },
    limits: { units: 500, sites: 3, members: 5, storageMb: 1024, apiTokens: 0, webhooks: 0 },
    features: { ...all(true), it: false, floor: false, api: false },
  },
  {
    id: "business", sort: 2, public: true, trialDays: 14, popular: true,
    name: { en: "Business", ru: "Бизнес", ka: "ბიზნესი" },
    text: { en: "A chain of stores with a warehouse", ru: "Сеть магазинов со складом", ka: "მაღაზიების ქსელი საწყობით" },
    prices: { USD: { m: 5900, y: 59000 }, EUR: { m: 5500, y: 55000 }, GEL: { m: 15900, y: 159000 } },
    limits: { units: 5000, sites: 25, members: 40, storageMb: 10240, apiTokens: 5, webhooks: 5 },
    features: all(true),
  },
  {
    id: "network", sort: 3, public: true, trialDays: 14,
    name: { en: "Network", ru: "Сеть", ka: "ქსელი" },
    text: { en: "Large chains, several regions, integrations", ru: "Крупные сети, несколько регионов, интеграции", ka: "დიდი ქსელები, რამდენიმე რეგიონი, ინტეგრაციები" },
    prices: { USD: { m: 14900, y: 149000 }, EUR: { m: 13900, y: 139000 }, GEL: { m: 39900, y: 399000 } },
    limits: { units: 50000, sites: 300, members: 400, storageMb: 102400, apiTokens: 50, webhooks: 50 },
    features: all(true),
  },
];

/**
 * A plan as the team edits it, cleaned: known keys only, numbers where numbers belong.
 * Throws a message key for what cannot be fixed silently.
 */
export function planDoc(b, old = {}) {
  const id = String(b.id ?? old.id ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(id)) throw new Error("err.planId");
  const l10n = (v, def) => Object.fromEntries(["en", "ru", "ka"].map((l) => [l, String(v?.[l] ?? def?.[l] ?? "").slice(0, 200)]));
  const money = (v) => (v === "" || v == null ? null : Math.max(0, Math.round(Number(v))));
  const prices = {};
  for (const c of CURRENCIES) prices[c] = { m: money(b.prices?.[c]?.m ?? old.prices?.[c]?.m), y: money(b.prices?.[c]?.y ?? old.prices?.[c]?.y) };
  const limits = {};
  for (const k of LIMITS) { const v = b.limits?.[k] ?? old.limits?.[k]; limits[k] = v === "" || v == null ? null : Math.max(0, Math.round(Number(v))); }
  const features = {};
  for (const f of FEATURES) features[f] = !!(b.features?.[f] ?? old.features?.[f] ?? true);
  const doc = {
    id, sort: Math.round(Number(b.sort ?? old.sort ?? 9)), public: !!(b.public ?? old.public ?? true),
    popular: !!(b.popular ?? old.popular ?? false), archived: !!(b.archived ?? old.archived ?? false),
    trialDays: Math.min(90, Math.max(0, Math.round(Number(b.trialDays ?? old.trialDays ?? 14)))),
    name: l10n(b.name, old.name), text: l10n(b.text, old.text), prices, limits, features,
  };
  if (!doc.name.en) throw new Error("err.planName");
  return doc;
}

/**
 * Overrides of an account or an organization: any subset of a plan plus money terms.
 *   limits, features      replace the plan's values one by one
 *   prices                a fixed price { USD: { m, y } } instead of the plan's
 *   discount              percent off the price (0–100)
 *   trialDays             another length of the trial
 *   note                  why (seen by the team only)
 */
export function overridesDoc(b = {}) {
  const out = {};
  if (b.limits) {
    out.limits = {};
    for (const k of LIMITS) if (k in b.limits && b.limits[k] !== "") out.limits[k] = b.limits[k] === null ? null : Math.max(0, Math.round(Number(b.limits[k])));
    if (!Object.keys(out.limits).length) delete out.limits;
  }
  if (b.features) {
    out.features = {};
    for (const f of FEATURES) if (f in b.features && b.features[f] !== null && b.features[f] !== "") out.features[f] = !!b.features[f];
    if (!Object.keys(out.features).length) delete out.features;
  }
  if (b.prices) {
    out.prices = {};
    for (const c of CURRENCIES) for (const p of PERIODS) {
      const v = b.prices?.[c]?.[p];
      if (v !== undefined && v !== null && v !== "") (out.prices[c] ??= {})[p] = Math.max(0, Math.round(Number(v)));
    }
    if (!Object.keys(out.prices).length) delete out.prices;
  }
  if (b.discount !== undefined && b.discount !== null && b.discount !== "") out.discount = Math.min(100, Math.max(0, Number(b.discount)));
  if (b.trialDays !== undefined && b.trialDays !== null && b.trialDays !== "") out.trialDays = Math.min(365, Math.max(0, Math.round(Number(b.trialDays))));
  if (b.note) out.note = String(b.note).slice(0, 500);
  return out;
}

/**
 * What an organization gets: the plan, then the account's overrides, then the organization's.
 * Returns { plan, limits, features, trialDays, price(cur, period) → minor units or null }.
 */
export function effective(plan, accountOv = {}, orgOv = {}) {
  const limits = { ...(plan?.limits ?? {}) };
  const features = { ...(plan?.features ?? {}) };
  let trialDays = plan?.trialDays ?? 14;
  for (const ov of [accountOv ?? {}, orgOv ?? {}]) {
    Object.assign(limits, ov.limits ?? {});
    Object.assign(features, ov.features ?? {});
    if (ov.trialDays !== undefined) trialDays = ov.trialDays;
  }
  for (const k of LIMITS) if (!(k in limits)) limits[k] = null;
  for (const f of FEATURES) if (!(f in features)) features[f] = true;
  const price = (cur, period) => {
    let base = plan?.prices?.[cur]?.[period] ?? null;
    let discount = 0;
    for (const ov of [accountOv ?? {}, orgOv ?? {}]) {
      if (ov.prices?.[cur]?.[period] !== undefined) base = ov.prices[cur][period];
      if (ov.discount !== undefined) discount = ov.discount;
    }
    return base === null ? null : Math.round(base * (100 - discount) / 100);
  };
  return { plan: plan?.id ?? null, limits, features, trialDays, price };
}

/** Usage against limits: [{ key, used, limit, share, warn, over }] for the keys that have a limit. */
export function usageRows(limits, usage) {
  return LIMITS.map((key) => {
    const limit = limits?.[key];
    const used = usage?.[key] ?? 0;
    if (limit === null || limit === undefined) return { key, used, limit: null, share: 0, warn: false, over: false };
    const share = limit === 0 ? (used > 0 ? 1 : 0) : used / limit;
    return { key, used, limit, share, warn: share >= WARN_AT, over: used > limit };
  });
}

/** Which limits a write grew beyond: compares counts before and after (a shrink is always allowed). */
export function grownOver(limits, before, after) {
  return LIMITS.filter((k) => limits?.[k] !== null && limits?.[k] !== undefined && (after[k] ?? 0) > (before[k] ?? 0) && (after[k] ?? 0) > limits[k]);
}
