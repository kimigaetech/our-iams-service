// Rules of plans (what an organization gets after overrides) and of jurisdictions (who pays how, which tax).
import { test, expect } from "bun:test";
import { DEFAULT_PLANS, effective, overridesDoc, planDoc, grownOver, usageRows } from "../shared/plans.js";
import { providersFor, taxOf, totals, regionOf } from "../shared/jurisdiction.js";

const start = DEFAULT_PLANS.find((p) => p.id === "start");

test("overrides: the account's first, then the organization's; a fixed price, then a discount", () => {
  const acc = overridesDoc({ limits: { units: 900, sites: "" }, discount: 20, features: { it: true } });
  const org = overridesDoc({ limits: { sites: 10 }, prices: { GEL: { m: 3000 } } });
  expect(acc.limits).toEqual({ units: 900 });
  const e = effective(start, acc, org);
  expect(e.limits.units).toBe(900);
  expect(e.limits.sites).toBe(10);
  expect(e.limits.members).toBe(start.limits.members);
  expect(e.features.it).toBe(true);
  expect(e.features.api).toBe(false);
  expect(e.price("GEL", "m")).toBe(2400);
  expect(e.price("USD", "y")).toBe(Math.round(19000 * 0.8));
  expect(effective(start, {}, { trialDays: 30 }).trialDays).toBe(30);
});

test("limits: only growth past a limit is refused; usage rows warn at 80%", () => {
  const lim = { units: 10, sites: 2, members: null };
  expect(grownOver(lim, { units: 9, sites: 2 }, { units: 11, sites: 2 })).toEqual(["units"]);
  expect(grownOver(lim, { units: 15 }, { units: 14 })).toEqual([]);
  expect(grownOver(lim, { members: 1 }, { members: 500 })).toEqual([]);
  const rows = usageRows(lim, { units: 8, sites: 3, members: 4 });
  expect(rows.find((r) => r.key === "units")).toMatchObject({ warn: true, over: false });
  expect(rows.find((r) => r.key === "sites")).toMatchObject({ over: true });
  expect(rows.find((r) => r.key === "members").limit).toBe(null);
});

test("a plan from the console is cleaned", () => {
  const p = planDoc({ id: "Pro-1", name: { en: "Pro" }, prices: { USD: { m: "990", y: "" } }, limits: { units: "100" }, trialDays: 500 });
  expect(p.id).toBe("pro-1");
  expect(p.prices.USD).toEqual({ m: 990, y: null });
  expect(p.limits.units).toBe(100);
  expect(p.limits.sites).toBe(null);
  expect(p.trialDays).toBe(90);
  expect(() => planDoc({ id: "x" })).toThrow();
});

test("regions and the ways to pay of a Georgian and an American installation", () => {
  const all = new Set(["paddle", "bog", "paypal", "transfer", "stripe"]);
  expect(regionOf("de")).toBe("EU");
  expect(regionOf("GE")).toBe("GE");
  expect(regionOf("GB")).toBe(null);
  expect(providersFor("GE", { region: "GE", kind: "person" }, all)).toEqual(["bog", "transfer", "paypal"]);
  expect(providersFor("GE", { region: "EU", kind: "person" }, all)).toEqual(["paddle"]);
  expect(providersFor("GE", { region: "EU", kind: "company" }, all)).toEqual(["paddle", "transfer", "paypal"]);
  expect(providersFor("US", { region: "GE", kind: "person" }, all)).toEqual(["paypal", "transfer"]);
  expect(providersFor("US", { region: "US", kind: "person" }, new Set(["paddle", "paypal", "transfer"]))).toEqual(["paddle", "paypal", "transfer"]);
});

test("taxes of invoices the seller issues itself", () => {
  const ge = { country: "GE", vat: true };
  expect(taxOf("GE", ge, { region: "GE" }, "bog")).toEqual({ rate: 18, note: "tax.vat", export: false });
  expect(taxOf("GE", { ...ge, vat: false }, { region: "GE" }, "bog").rate).toBe(0);
  expect(taxOf("GE", ge, { region: "EU", kind: "company", vatId: "DE1" }, "transfer").note).toBe("tax.reverse");
  expect(taxOf("GE", ge, { region: "US" }, "paypal")).toEqual({ rate: 0, note: "tax.export", export: true });
  expect(taxOf("GE", ge, { region: "EU" }, "paddle").note).toBe("tax.mor");
  expect(totals([{ amount: 15900 }], 18)).toEqual({ subtotal: 15900, tax: 2862, total: 18762 });
});
