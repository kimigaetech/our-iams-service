// Accounting view of a unit: useful life (model → class → parents → settings), straight-line depreciation,
// book value on a date. Amounts in minor units of the unit's own currency.
import { pathOf, index } from "./tree.js";

const MONTH = (y, m) => y * 12 + m;

/** Useful life in years: the model's, else the closest class up the tree, else the default in settings. */
export function lifeYearsOf(classes, model, settings, ix = index(classes)) {
  if (model?.lifeYears) return model.lifeYears;
  const p = pathOf(classes, model?.classId, ix);
  for (let i = p.length - 1; i >= 0; i--) if (p[i].lifeYears) return p[i].lifeYears;
  return settings?.depreciation?.lifeYears ?? 5;
}

/**
 * { cost, life, monthly, months, accumulated, book, start, end, cur } of a unit at `at` (ms), or null without
 * a cost. Disposed units are worth nothing from the disposal on.
 */
export function bookValue(unit, lifeYears, settings, at = Date.now()) {
  const cost = unit.cost?.minor;
  if (!cost || !lifeYears) return null;
  const d = settings?.depreciation ?? {};
  const salvage = Math.round(cost * (Number(d.salvagePct) || 0) / 100);
  const acq = new Date(unit.acquiredAt ?? unit.createdAt ?? at);
  const startM = MONTH(acq.getUTCFullYear(), acq.getUTCMonth()) + (d.start === "same_month" ? 0 : 1);
  const now = new Date(at);
  const total = Math.round(lifeYears * 12);
  const months = Math.max(0, Math.min(total, MONTH(now.getUTCFullYear(), now.getUTCMonth()) - startM + 1));
  const monthly = (cost - salvage) / total;
  let accumulated = Math.round(monthly * months);
  if (unit.state === "disposed" && unit.disposedAt && unit.disposedAt <= at) accumulated = cost;
  const startDate = Date.UTC(Math.floor(startM / 12), startM % 12, 1);
  const endM = startM + total;
  return {
    cost, cur: unit.cost.cur, life: lifeYears, monthly: Math.round(monthly), months, total,
    accumulated, book: Math.max(0, cost - accumulated), start: startDate, end: Date.UTC(Math.floor(endM / 12), endM % 12, 1),
  };
}
