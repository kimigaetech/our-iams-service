// The real platform on a temporary folder with the payment stand-in (MOCKPAY): the first owner, clients of three
// regions, organizations with their own people, limits and features of plans, payments through every provider
// with signed webhooks, renewals by a saved card, the life of an unpaid organization, access of support, short
// names, refunds, and a second cell on another process.
import { test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textOf } from "../server/mail/message.js";

const PORT = 20000 + Math.floor(Math.random() * 2000);
const CELL_PORT = PORT + 1;
const BASE = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), "iams-saas-"));
const cellDir = mkdtempSync(join(tmpdir(), "iams-cell-"));
const SECRET_KEY = Buffer.alloc(32, 7).toString("base64");
let proc, cellProc, setupLink = "";
const logs = [];
afterAll(() => { if (process.env.SHOW_LOGS) for (const l of logs) console.log(l.err); });

async function startProc(args, env, waitUrl) {
  const p = Bun.spawn([process.execPath, "server/main.js", ...args], { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  const out = { text: "", err: "" };
  (async () => { for await (const c of p.stdout) out.text += new TextDecoder().decode(c); })();
  (async () => { for await (const c of p.stderr) out.err += new TextDecoder().decode(c); })();
  logs.push(out);
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${waitUrl}/api/health`)).ok) return { p, out }; } catch { /* starting */ } await Bun.sleep(100); }
  throw new Error("server did not start");
}
beforeAll(async () => {
  const s = await startProc([], { PORT: String(PORT), DATA_DIR: dir, APP_URL: BASE, MOCKPAY: "1", SECRET_KEY }, BASE);
  proc = s.p;
  for (let i = 0; i < 30 && !setupLink; i++) { setupLink = s.out.text.match(/(http\S+#\/setup\?t=[\w-]+)/)?.[1] ?? ""; await Bun.sleep(100); }
  cellProc = (await startProc(["--cell"], { PORT: String(CELL_PORT), DATA_DIR: cellDir, APP_URL: `http://localhost:${CELL_PORT}`, CELL_ID: "us1", CELL_REGION: "US", CELL_SECRET: "cell-secret-of-us1-0123456789", SECRET_KEY, PLATFORM_URL: BASE }, `http://localhost:${CELL_PORT}`)).p;
});
afterAll(() => { proc?.kill(); cellProc?.kill(); for (const d of [dir, cellDir]) try { rmSync(d, { recursive: true, force: true }); } catch { /* Windows may hold files */ } });

/** A browser: cookies by name, redirects by hand. */
function client(base = BASE) {
  const jar = new Map();
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const keep = (r) => { for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(";"); const [k, ...v] = kv.split("="); if (v.join("=")) jar.set(k, v.join("=")); else jar.delete(k); } };
  async function raw(method, url, body, headers = {}) {
    const full = url.startsWith("http") ? url : `${base}${url}`;
    const r = await fetch(full, { method, redirect: "manual", headers: { Cookie: cookie(), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    keep(r);
    return r;
  }
  async function call(method, path, body) {
    const r = await raw(method, path.startsWith("/") || path.startsWith("http") ? path : `/api/${path}`, method === "GET" ? undefined : (body ?? {}));
    const data = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
    return { status: r.status, data, location: r.headers.get("location") };
  }
  /** Follows a navigation (redirects, a form post on a stand-in page) until it lands on the app. */
  async function follow(url, method = "GET") {
    let r = await raw(method, url, method === "POST" ? "" : undefined, method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {});
    let loc = r.headers.get("location");
    for (let i = 0; i < 6 && loc && !loc.includes("#"); i++) { r = await raw("GET", new URL(loc, url.startsWith("http") ? url : base).href); loc = r.headers.get("location") ?? loc; if (!r.headers.get("location")) break; }
    return loc;
  }
  return { call, raw, follow, get: (p) => call("GET", p), post: (p, b) => call("POST", p, b), put: (p, b) => call("PUT", p, b), patch: (p, b) => call("PATCH", p, b), del: (p) => call("DELETE", p), jar };
}
const STRONG = "Mtatsminda-cable-car-1905";
let owner;
const mails = async (to) => (await owner.get("admin/mail/log")).data.items.filter((m) => m.to_addr === to);
async function newClient(login, country, extra = {}) {
  const c = client();
  const r = await c.post("auth/signup", { login, name: extra.name ?? login, email: `${login}@example.com`, password: STRONG, country, accept: true, ...extra });
  expect(r.status).toBe(200);
  const letter = (await mails(`${login}@example.com`))[0];
  const link = letter.text.match(/(\/api\/auth\/verify\?t=[\w-]+)/)[1];
  await c.get(link);
  return c;
}
/** Signs the owner into an organization through the bridge; returns a browser of that organization. */
async function openOrg(c, org) {
  const r = await c.get(`orgs/${org.id}/open`);
  expect(r.status).toBe(302);
  const o = client(new URL(r.location).origin);
  const b = await o.raw("GET", r.location);
  expect(b.headers.get("location")).toBe(`/o/${org.n}/#/`);
  return o;
}

let ge, geOrg, geBooks;
test("the first owner of the platform comes from a one-time link; a client signs up with a country and documents", async () => {
  expect(setupLink).toContain("#/setup?t=");
  const t = setupLink.split("t=")[1];
  owner = client();
  expect((await owner.post("auth/setup", { token: t, login: "owner", name: "Platform Owner", email: "owner@kimigae.example", password: STRONG })).status).toBe(200);
  expect((await owner.post("auth/setup", { token: t, login: "owner2", name: "X", email: "x@kimigae.example", password: STRONG })).status).toBe(400);
  expect((await owner.post("auth/signin", { login: "owner", password: STRONG })).status).toBe(200);
  const me = (await owner.get("auth/me")).data;
  expect(me.user.kind).toBe("team");
  expect(me.user.role).toBe("owner");

  const bad = client();
  expect((await bad.post("auth/signup", { login: "nobody", name: "N", email: "n@example.com", password: STRONG, country: "BR", accept: true })).data.error).toBe("err.region");
  expect((await bad.post("auth/signup", { login: "nobody", name: "N", email: "n@example.com", password: STRONG, country: "GE" })).data.error).toBe("err.acceptTerms");

  ge = await newClient("nino", "GE", { name: "Nino Beridze", company: "Batumi Market LLC" });
  const gme = (await ge.get("auth/me")).data;
  expect(gme.user.kind).toBe("client");
  expect(gme.account.region).toBe("GE");
  expect(gme.account.kind).toBe("company");
  expect(gme.gates).toEqual([]);
  expect(gme.toAccept).toEqual([]);
  // The client has no console, the team has no client pages.
  expect((await ge.get("console/stats")).status).toBe(403);
});

test("an organization: books with sample data, the owner through the bridge, its people sign in by login", async () => {
  const r = await ge.post("orgs", { name: "Batumi Market", plan: "start", sample: true });
  expect(r.status).toBe(200);
  geOrg = r.data;
  expect(geOrg.n).toBe(1001);
  expect(geOrg.status).toBe("trial");
  expect(geOrg.currency).toBe("GEL");
  geBooks = await openOrg(ge, geOrg);
  const me = (await geBooks.get(`/o/${geOrg.n}/api/auth/me`)).data;
  expect(me.user.owner).toBe(true);
  expect(me.user.kind).toBe("admin");
  expect(me.org.status).toBe("trial");
  expect(me.org.usage.units).toBeGreaterThan(50);
  // The bridge token works once.
  const again = await ge.get(`orgs/${geOrg.id}/open`);
  const once = client();
  await once.raw("GET", again.location);
  expect((await once.raw("GET", again.location)).headers.get("location")).toContain("bridge=expired");

  const add = await geBooks.post(`/o/${geOrg.n}/api/books/members`, { login: "keti", name: "Keti Store", password: STRONG, kind: "staff", template: "store" });
  expect(add.status).toBe(200);
  const keti = client();
  expect((await keti.post(`/o/${geOrg.n}/api/auth/signin`, { login: "keti", password: STRONG })).status).toBe(200);
  expect((await keti.get(`/o/${geOrg.n}/api/auth/me`)).data.user.login).toBe("keti");
  // A session of one organization is not a session of the platform, and the other way round.
  expect((await keti.get("auth/me")).status).toBe(401);
  expect((await ge.get(`/o/${geOrg.n}/api/auth/me`)).status).toBe(401);
  // Sign-up into an organization does not exist; the owner cannot be demoted.
  expect((await keti.post(`/o/${geOrg.n}/api/auth/signup`, { login: "x", password: STRONG })).status).toBe(403);
  const ownerId = (await ge.get("auth/me")).data.user.id;
  expect((await geBooks.call("DELETE", `/o/${geOrg.n}/api/books/members/${ownerId}`)).data.error).toBe("err.ownerFixed");
});

test("limits and features of the plan: a write that grows past a limit is rolled back; a switched-off part answers 402", async () => {
  const me = (await geBooks.get(`/o/${geOrg.n}/api/auth/me`)).data;
  const sites = me.org.usage.sites;
  expect(sites).toBeGreaterThanOrEqual(3);
  // Start allows 3 sites; the sample has more, so a new site is refused, an edit is not.
  const site = await geBooks.post(`/o/${geOrg.n}/api/books/sites`, { name: { en: "Store 99" }, kind: "store" });
  expect(site.status).toBe(402);
  expect(site.data.error).toBe("err.planLimit");
  expect((await geBooks.get(`/o/${geOrg.n}/api/auth/me`)).data.org.usage.sites).toBe(sites);
  // The team lifts the limit for this organization only.
  const list = (await owner.get("console/orgs")).data.items;
  expect(list.find((o) => o.id === geOrg.id).owner.email).toBe("nino@example.com");
  expect((await owner.patch(`console/orgs/${geOrg.id}`, { overrides: { limits: { sites: 50 }, features: { it: true }, discount: 10, note: "launch partner" } })).status).toBe(200);
  expect((await geBooks.post(`/o/${geOrg.n}/api/books/sites`, { name: { en: "Store 99" }, kind: "store" })).status).toBe(200);
  // Start has no API: tokens are refused.
  expect((await geBooks.post(`/o/${geOrg.n}/api/integrations/tokens`, { name: "x", perms: ["export"] })).data.error).toBe("err.planFeature");
  const view = (await ge.get(`orgs/${geOrg.id}`)).data;
  expect(view.limits.sites).toBe(50);
  expect(view.price).toBe(Math.round(4900 * 0.9));
});

test("Bank of Georgia: a checkout page, a signed callback, the receipt; the card is saved and renews the next period", async () => {
  const pay = await ge.post(`orgs/${geOrg.id}/pay`, { provider: "bog" });
  expect(pay.status).toBe(200);
  expect(pay.data.url).toContain("/mockpay/bog/pay/");
  // The payer presses "Pay" on the bank's page.
  const back = await ge.follow(pay.data.url, "POST");
  expect(back).toContain("paid=1");
  const org = (await ge.get(`orgs/${geOrg.id}`)).data;
  expect(org.status).toBe("active");
  const inv = org.invoices[0];
  expect(inv.status).toBe("paid");
  expect(inv.no).toMatch(/^KT-\d{4}-0001$/);
  expect(inv.taxNote).toBe("tax.noVat");
  expect(inv.export).toBe(false);
  // The trial days are not lost: the paid period starts when the trial ends.
  expect(org.periodStart).toBe(geOrg.trialUntil);
  const acc = (await ge.get("account")).data;
  expect(acc.methods.length).toBe(1);
  expect(acc.methods[0].label).toContain("1111");
  expect((await geBooks.get(`/o/${geOrg.n}/api/auth/me`)).data.org.status).toBe("active");

  // The period is about to end: the renewal charges the saved card.
  const end = Date.now() + 86400e3;
  expect((await owner.patch(`console/orgs/${geOrg.id}`, { periodEnd: end })).status).toBe(200);
  expect((await owner.post("console/jobs")).status).toBe(200);
  await Bun.sleep(300);
  const after = (await ge.get(`orgs/${geOrg.id}`)).data;
  expect(after.invoices.length).toBe(2);
  expect(after.invoices[0].status).toBe("paid");
  expect(after.periodStart).toBe(end);
  expect(after.status).toBe("active");
});

test("a short name works only with an active subscription and leads to the number", async () => {
  expect((await ge.patch(`orgs/${geOrg.id}`, { slug: "batumi-market" })).status).toBe(200);
  const r = await fetch(`${BASE}/o/batumi-market/api/config`, { redirect: "manual" });
  expect(r.status).toBe(302);
  expect(r.headers.get("location")).toBe(`/o/${geOrg.n}/api/config`);
  expect((await ge.patch(`orgs/${geOrg.id}`, { slug: "api" })).data.error).toBe("err.slug");
});

test("support looks in only while the organization allows it", async () => {
  const sup = client();
  const add = await owner.post("console/team", { login: "lela", name: "Lela Support", password: STRONG, role: "support" });
  expect(add.status).toBe(200);
  expect((await sup.post("auth/signin", { login: "lela", password: STRONG })).status).toBe(200);
  expect((await sup.get(`console/orgs/${geOrg.id}/support`)).data.error).toBe("err.supportClosed");
  expect((await sup.patch(`console/orgs/${geOrg.id}`, { overrides: {} })).status).toBe(403);
  expect((await geBooks.put(`/o/${geOrg.n}/api/admin/support`, { days: 1 })).status).toBe(200);
  const r = await sup.get(`console/orgs/${geOrg.id}/support`);
  expect(r.status).toBe(302);
  const inside = client();
  await inside.raw("GET", r.location);
  const me = (await inside.get(`/o/${geOrg.n}/api/auth/me`)).data;
  expect(me.user.support).toBe(true);
  expect((await inside.get(`/o/${geOrg.n}/api/books/boot`)).status).toBe(200);
  // Support cannot give itself more time; closing the access ends its session.
  expect((await inside.put(`/o/${geOrg.n}/api/admin/support`, { days: 30 })).status).toBe(403);
  expect((await geBooks.put(`/o/${geOrg.n}/api/admin/support`, { days: 0 })).status).toBe(200);
  expect((await inside.get(`/o/${geOrg.n}/api/auth/me`)).status).toBe(401);
  const log = (await owner.get("console/log")).data.items;
  expect(log.some((l) => l.action === "org.support" && l.staff_name === "Lela Support")).toBe(true);
});

test("the EU: a private person pays only through Paddle, which adds the tax; a company may pay by transfer with reverse charge", async () => {
  const anna = await newClient("anna", "DE", { name: "Anna Keller" });
  const org = (await anna.post("orgs", { name: "Keller Haushaltswaren", plan: "business" })).data;
  expect(org.currency).toBe("EUR");
  const view = (await anna.get(`orgs/${org.id}`)).data;
  expect(view.providers).toEqual(["paddle"]);
  expect((await anna.post(`orgs/${org.id}/pay`, { provider: "transfer" })).data.error).toBe("err.provider");
  const pay = (await anna.post(`orgs/${org.id}/pay`, { provider: "paddle" })).data;
  expect(pay.url).toContain("/mockpay/paddle/pay/");
  await anna.follow(pay.url, "POST");
  const inv = (await anna.get(`orgs/${org.id}`)).data.invoices[0];
  expect(inv.status).toBe("paid");
  expect(inv.subtotal).toBe(5500);
  expect(inv.tax).toBe(440);
  expect(inv.total).toBe(5940);
  expect(inv.taxNote).toBe("tax.mor");
  expect(inv.export).toBe(true);

  expect((await anna.put("account", { kind: "company", legalName: "Keller GmbH", vatId: "DE123456789", country: "DE", address: "Berlin" })).status).toBe(200);
  const v2 = (await anna.get(`orgs/${org.id}`)).data;
  expect(v2.providers).toEqual(["paddle", "transfer", "paypal"]);
  const t = (await anna.post(`orgs/${org.id}/pay`, { provider: "transfer" })).data;
  expect(t.transfer).toBe(true);
  const open = (await anna.get(`invoices/${t.invoiceId}`)).data;
  expect(open.taxNote).toBe("tax.reverse");
  expect(open.buyer.vatId).toBe("DE123456789");
  // The money came to the bank: the team marks it.
  expect((await owner.post(`console/billing/invoices/${t.invoiceId}/paid`, { ref: "SEPA-77" })).data.status).toBe("paid");
});

test("the USA: PayPal is captured when the payer comes back; a refund goes through the provider", async () => {
  const mike = await newClient("mike", "US", { name: "Mike Brooks" });
  const org = (await mike.post("orgs", { name: "Brooks Hardware", plan: "network", period: "y" })).data;
  expect(org.currency).toBe("USD");
  const pay = (await mike.post(`orgs/${org.id}/pay`, { provider: "paypal" })).data;
  const back = await mike.follow(pay.url, "POST");
  expect(back).toContain("paid=1");
  const inv = (await mike.get(`orgs/${org.id}`)).data.invoices[0];
  expect(inv.status).toBe("paid");
  expect(inv.total).toBe(149000);
  expect(inv.taxNote).toBe("tax.export");
  const refund = await owner.post(`console/billing/invoices/${inv.id}/refund`, {});
  expect(refund.data.status).toBe("refunded");
  // Stripe is off by default: not offered.
  expect((await mike.get(`orgs/${org.id}`)).data.providers).not.toContain("stripe");
});

test("an unpaid organization: grace, then read-only (reads and exports keep working), then suspension", async () => {
  const c = await newClient("levan", "GE", { name: "Levan" });
  const org = (await c.post("orgs", { name: "Levan Shop", plan: "start", sample: true })).data;
  const books = await openOrg(c, org);
  expect((await owner.patch(`console/orgs/${org.id}`, { trialUntil: Date.now() - 1000 })).status).toBe(200);
  await owner.post("console/jobs");
  expect((await c.get(`orgs/${org.id}`)).data.status).toBe("readonly");
  const me = (await books.get(`/o/${org.n}/api/auth/me`)).data;
  expect(me.org.status).toBe("readonly");
  expect((await books.get(`/o/${org.n}/api/books/units?limit=5`)).status).toBe(200);
  expect((await books.get(`/o/${org.n}/api/books/export`)).status).toBe(200);
  const w = await books.post(`/o/${org.n}/api/books/sites`, { name: { en: "New" }, kind: "store" });
  expect(w.status).toBe(402);
  expect(w.data.error).toBe("err.orgReadonly");
  // Paying brings it back.
  const pay = (await c.post(`orgs/${org.id}/pay`, { provider: "transfer" })).data;
  await owner.post(`console/billing/invoices/${pay.invoiceId}/paid`, {});
  expect((await c.get(`orgs/${org.id}`)).data.status).toBe("active");
  // Writes are back; what stops this one now is the limit of the plan, not the status.
  expect((await books.post(`/o/${org.n}/api/books/sites`, { name: { en: "New" }, kind: "store" })).data.error).toBe("err.planLimit");
});

test("webhooks with a wrong signature are refused", async () => {
  const r = await fetch(`${BASE}/api/pay/paddle/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "Paddle-Signature": "ts=1;h1=00" }, body: JSON.stringify({ event_type: "transaction.completed", data: { custom_data: { invoice_id: "x" } } }) });
  expect(r.status).toBe(400);
  const b = await fetch(`${BASE}/api/pay/bog/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "Callback-Signature": "AAAA" }, body: JSON.stringify({ event: "order_payment", body: { order_id: "x" } }) });
  expect(b.status).toBe(400);
});

test("a second cell on another server: an organization moves there with its data, its address follows", async () => {
  const add = await owner.post("console/cells", { id: "us1", region: "US", url: `http://localhost:${CELL_PORT}`, secret: "cell-secret-of-us1-0123456789" });
  expect(add.status).toBe(200);
  const cells = (await owner.get("console/cells")).data.items;
  expect(cells.find((c) => c.id === "us1").info.orgs).toBe(0);
  const units = (await geBooks.get(`/o/${geOrg.n}/api/auth/me`)).data.org.usage.units;
  const mv = await owner.post(`console/orgs/${geOrg.id}/move`, { cell: "us1" });
  expect(mv.status).toBe(200);
  expect(mv.data.cell).toBe("us1");
  const r = await fetch(`${BASE}/o/${geOrg.n}/api/config`, { redirect: "manual" });
  expect(r.status).toBe(307);
  expect(r.headers.get("location")).toBe(`http://localhost:${CELL_PORT}/o/${geOrg.n}/api/config`);
  // The owner opens it again: the bridge now points at the cell, and the books are all there.
  const books = await openOrg(ge, geOrg);
  const me = (await books.get(`/o/${geOrg.n}/api/auth/me`)).data;
  expect(me.org.usage.units).toBe(units);
  expect(me.org.status).toBe("active");
  // A forged command to the cell is refused.
  const forged = await fetch(`http://localhost:${CELL_PORT}/cell/v1/info`, { method: "POST", headers: { "X-Cell-Time": String(Date.now()), "X-Cell-Sign": "00" }, body: "{}" });
  expect(forged.status).toBe(401);
});
