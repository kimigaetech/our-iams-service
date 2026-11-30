// The ledger of the platform: invoices, payments, saved payment methods. It is the source of truth; providers
// only move money. An organization is billed per period of its plan: the invoice is issued a few days before
// the period, paid by a saved card where the provider can charge one (Bank of Georgia), otherwise by the client
// through a checkout or a bank transfer.
import { json, fail, body, newId, redirect } from "../http.js";
import { letter } from "../mail/texts.js";
import { effective } from "../../shared/plans.js";
import { INSTALLS, PROVIDERS, MERCHANT_OF_RECORD, AUTO_CHARGE, providersFor, taxOf, totals } from "../../shared/jurisdiction.js";
import { FACTORIES, PROVIDER_FIELDS, SECRET_FIELDS, REQUIRED } from "./providers.js";

const DAY = 86400e3;
const RENEW_BEFORE = 3 * DAY;
const MASK = "••••••";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS invoices(
    id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, account_id TEXT NOT NULL, org_id TEXT, currency TEXT NOT NULL,
    lines TEXT NOT NULL, subtotal INTEGER NOT NULL, tax INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, tax_rate REAL NOT NULL DEFAULT 0,
    tax_note TEXT, export INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', provider TEXT, buyer TEXT NOT NULL, seller TEXT NOT NULL,
    plan TEXT, period TEXT, period_start INTEGER, period_end INTEGER, due_at INTEGER, paid_at INTEGER, created_at INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'period', note TEXT
  );
  CREATE INDEX IF NOT EXISTS invoices_org ON invoices(org_id, created_at);
  CREATE INDEX IF NOT EXISTS invoices_account ON invoices(account_id, created_at);
  CREATE TABLE IF NOT EXISTS payments(
    id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, provider TEXT NOT NULL, ref TEXT, amount INTEGER NOT NULL, currency TEXT NOT NULL,
    status TEXT NOT NULL, at INTEGER NOT NULL, by TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS payments_ref ON payments(provider, ref) WHERE ref IS NOT NULL;
  CREATE TABLE IF NOT EXISTS methods(
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL, provider TEXT NOT NULL, label TEXT NOT NULL, data TEXT NOT NULL, expires TEXT,
    created_at INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS checkouts(id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, provider TEXT NOT NULL, ref TEXT, save INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS checkouts_ref ON checkouts(provider, ref);
`;

/**
 *   center     the center (settings, organizations, plans, paid())
 *   fetchFn    for the providers (tests send it to the stand-in)
 */
export function makeLedger({ db, config, box, mail, appUrl, center, fetchFn = fetch, now = () => Date.now() }) {
  db.exec(SCHEMA);
  const jsonOf = (v, d) => { try { return JSON.parse(v); } catch { return d; } };

  // ---------- providers ----------
  function providerConf(masked = false) {
    const c = config.get("billing", {});
    const out = {};
    for (const p of PROVIDERS) {
      const v = { on: p === "transfer", ...PROVIDER_FIELDS[p], ...(c[p] ?? {}) };
      for (const k of Object.keys(v)) if (SECRET_FIELDS.has(k)) v[k] = masked ? (v[k] ? MASK : "") : box.open(v[k]);
      out[p] = v;
    }
    return out;
  }
  function setProviderConf(b) {
    const c = config.get("billing", {});
    for (const p of PROVIDERS) {
      if (!b[p]) continue;
      const cur = { on: p === "transfer", ...PROVIDER_FIELDS[p], ...(c[p] ?? {}) };
      if ("on" in b[p]) cur.on = !!b[p].on;
      for (const k of [...Object.keys(PROVIDER_FIELDS[p]), "base", "authBase"]) {
        if (!(k in b[p])) continue;
        const v = String(b[p][k] ?? "").trim();
        if (SECRET_FIELDS.has(k)) { if (v !== MASK) cur[k] = v ? box.seal(v) : ""; } else cur[k] = v.slice(0, 4000);
      }
      c[p] = cur;
    }
    config.set("billing", c);
  }
  const ready = (p, c) => c[p].on && REQUIRED[p].every((k) => c[p][k]);
  function enabled() { const c = providerConf(); return new Set(PROVIDERS.filter((p) => ready(p, c))); }
  function provider(p) {
    const c = providerConf();
    if (!ready(p, c) || !FACTORIES[p]) return null;
    return FACTORIES[p](c[p], { fetchFn });
  }

  // ---------- buyers, sellers, methods ----------
  function buyerOf(o) {
    const acc = center.accountOf(o.owner_id) ?? {};
    const u = db.query("SELECT name, email FROM users WHERE id = ?").get(o.owner_id) ?? {};
    const ob = jsonOf(o.billing, {});
    const src = ob.kind ? ob : { kind: acc.kind, legalName: acc.legal_name, taxId: acc.tax_id, vatId: acc.vat_id, address: acc.address };
    return { kind: src.kind === "company" ? "company" : "person", name: src.legalName || u.name, taxId: src.taxId ?? null, vatId: src.vatId ?? null, address: src.address ?? null, country: acc.country, region: o.region, email: u.email };
  }
  const sellerNow = () => { const s = center.settings(); return { ...s.seller, jurisdiction: s.jurisdiction }; };
  const providersForOrg = (o) => (o ? providersFor(center.settings().jurisdiction, buyerOf(o), enabled()) : []);
  const methodView = (m) => ({ id: m.id, provider: m.provider, label: m.label, expires: m.expires, createdAt: m.created_at });
  const methods = (accountId) => db.query("SELECT * FROM methods WHERE account_id = ? AND active = 1 ORDER BY created_at DESC").all(accountId).map(methodView);
  const dropMethod = (accountId, id) => db.query("UPDATE methods SET active = 0 WHERE id = ? AND account_id = ?").run(id, accountId);
  /** The method that pays an organization: its own, else the owner's default. */
  function methodFor(o) {
    const id = o.pay_method || center.accountOf(o.owner_id)?.default_method;
    const m = id ? db.query("SELECT * FROM methods WHERE id = ? AND active = 1").get(id) : null;
    return m ? { ...m, data: jsonOf(box.open(m.data), {}) } : null;
  }

  // ---------- invoices ----------
  function view(r) {
    if (!r) return null;
    const o = r.org_id ? center.orgRow(r.org_id) : null;
    return {
      id: r.id, no: r.no, accountId: r.account_id, orgId: r.org_id, org: o ? { n: o.n, name: o.name } : null, currency: r.currency, lines: jsonOf(r.lines, []),
      subtotal: r.subtotal, tax: r.tax, total: r.total, taxRate: r.tax_rate, taxNote: r.tax_note, export: !!r.export, status: r.status, provider: r.provider,
      buyer: jsonOf(r.buyer, {}), seller: jsonOf(r.seller, {}), plan: r.plan, period: r.period, periodStart: r.period_start, periodEnd: r.period_end,
      dueAt: r.due_at, paidAt: r.paid_at, createdAt: r.created_at, kind: r.kind, note: r.note,
      payments: db.query("SELECT id, provider, ref, amount, currency, status, at, by FROM payments WHERE invoice_id = ? ORDER BY at").all(r.id),
    };
  }
  const invoice = (id) => view(db.query("SELECT * FROM invoices WHERE id = ?").get(id));
  function invoices({ orgId, accountId, status, limit = 200 } = {}) {
    let sql = "SELECT * FROM invoices WHERE 1 = 1";
    const a = [];
    if (orgId) { sql += " AND org_id = ?"; a.push(orgId); }
    if (accountId) { sql += " AND account_id = ?"; a.push(accountId); }
    if (status) { sql += " AND status = ?"; a.push(status); }
    return db.query(`${sql} ORDER BY created_at DESC LIMIT ${Number(limit) || 200}`).all(...a).map(view);
  }
  function nextNo() {
    const y = new Date(now()).getUTCFullYear();
    const prefix = `${center.settings().invoicePrefix}-${y}-`;
    const last = db.query("SELECT no FROM invoices WHERE no LIKE ? ORDER BY no DESC LIMIT 1").get(`${prefix}%`)?.no;
    return `${prefix}${String((last ? Number(last.slice(prefix.length)) : 0) + 1).padStart(4, "0")}`;
  }
  const addPeriod = (t, period) => { const d = new Date(t); if (period === "y") d.setUTCFullYear(d.getUTCFullYear() + 1); else d.setUTCMonth(d.getUTCMonth() + 1); return d.getTime(); };
  /** When the next paid period of an organization starts: after the trial, right after the paid one, or now. */
  function nextStart(o) {
    if (o.status === "trial" && o.trial_until > now()) return o.trial_until;
    if (["active", "past_due"].includes(o.status) && o.period_end) return o.period_end;
    return now();
  }
  /** A tax for the way it will be paid; a seller of record adds its own. */
  function priced(inv, provider) {
    const install = center.settings().jurisdiction;
    const buyer = jsonOf(inv.buyer, {});
    const seller = jsonOf(inv.seller, {});
    const tx = taxOf(install, { country: INSTALLS[install].country, vat: !!seller.vat }, buyer, provider ?? "transfer");
    const t = totals(jsonOf(inv.lines, []), tx.rate);
    return { ...t, rate: tx.rate, note: tx.note, export: tx.export ? 1 : 0 };
  }
  /** The invoice of the next period of an organization (or the open one, if there is one). */
  function issue(o, { period } = {}) {
    const open = db.query("SELECT * FROM invoices WHERE org_id = ? AND status = 'open' AND kind = 'period' ORDER BY created_at DESC LIMIT 1").get(o.id);
    if (open) return open;
    const plan = center.planBy(o.plan);
    const acc = center.accountOf(o.owner_id);
    const per = period ?? o.period;
    const price = effective(plan, jsonOf(acc?.overrides, {}), jsonOf(o.overrides, {})).price(o.currency, per);
    if (price === null || price === undefined) throw Object.assign(new Error("err.noPrice"), { status: 400 });
    const start = nextStart(o);
    const end = addPeriod(start, per);
    const planName = plan?.name?.en ?? o.plan;
    const lines = [{ text: `${planName} · ${o.name} (#${o.n}) · ${per === "y" ? "12 months" : "1 month"}`, amount: price, qty: 1 }];
    const id = newId();
    const row = { buyer: JSON.stringify(buyerOf(o)), seller: JSON.stringify(sellerNow()), lines: JSON.stringify(lines) };
    const p = priced(row, providersForOrg(o)[0]);
    db.query(`INSERT INTO invoices(id, no, account_id, org_id, currency, lines, subtotal, tax, total, tax_rate, tax_note, export, status, buyer, seller, plan, period, period_start, period_end, due_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, nextNo(), o.owner_id, o.id, o.currency, row.lines, p.subtotal, p.tax, p.total, p.rate, p.note, p.export, row.buyer, row.seller, o.plan, per, start, end, Math.max(start, now() + DAY), now());
    if (per !== o.period) db.query("UPDATE orgs SET period = ? WHERE id = ?").run(per, o.id);
    return db.query("SELECT * FROM invoices WHERE id = ?").get(id);
  }
  /** Re-prices an open invoice for the way it is going to be paid (a seller of record changes the tax). */
  function reprice(inv, providerId) {
    const p = priced(inv, providerId);
    db.query("UPDATE invoices SET subtotal = ?, tax = ?, total = ?, tax_rate = ?, tax_note = ?, export = ?, provider = ? WHERE id = ? AND status = 'open'").run(p.subtotal, p.tax, p.total, p.rate, p.note, p.export, providerId, inv.id);
    return db.query("SELECT * FROM invoices WHERE id = ?").get(inv.id);
  }

  // ---------- paying ----------
  async function payNow(o, opts) {
    const inv = issue(o, { period: opts.period });
    return checkout(inv.id, opts);
  }
  /**
   * Pays an open invoice: with a saved card when one is given and its provider can charge it; by a bank
   * transfer (the invoice shows the details); otherwise a checkout page of the provider.
   */
  async function checkout(invId, { provider: pid, methodId, returnTo, save = true, lang } = {}) {
    let inv = db.query("SELECT * FROM invoices WHERE id = ?").get(invId);
    if (!inv || inv.status !== "open") throw Object.assign(new Error("err.invoiceNotOpen"), { status: 400 });
    const o = inv.org_id ? center.orgRow(inv.org_id) : null;
    if (methodId) {
      const m = db.query("SELECT * FROM methods WHERE id = ? AND account_id = ? AND active = 1").get(methodId, inv.account_id);
      if (!m) throw Object.assign(new Error("err.method"), { status: 400 });
      inv = reprice(inv, m.provider);
      const r = await chargeSaved(inv, { ...m, data: jsonOf(box.open(m.data), {}) });
      return { invoiceId: inv.id, ...r };
    }
    const allowed = o ? providersForOrg(o) : [...enabled()];
    if (!allowed.includes(pid)) throw Object.assign(new Error("err.provider"), { status: 400, params: { allowed } });
    inv = reprice(inv, pid);
    if (pid === "transfer") return { invoiceId: inv.id, transfer: true };
    const prov = provider(pid);
    const back = `${appUrl}/api/pay/${pid}/return?inv=${inv.id}${returnTo ? `&to=${encodeURIComponent(returnTo)}` : ""}`;
    const r = await prov.checkout({
      invoice: view(inv), returnUrl: back, cancelUrl: `${appUrl}/#/invoices/${inv.id}?cancelled=1`, webhookUrl: `${appUrl}/api/pay/${pid}/webhook`,
      save: save && AUTO_CHARGE.has(pid), lang,
    });
    db.query("INSERT INTO checkouts(id, invoice_id, provider, ref, save, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(newId(), inv.id, pid, r.ref, save && AUTO_CHARGE.has(pid) ? 1 : 0, now());
    return { invoiceId: inv.id, url: r.url };
  }
  async function chargeSaved(inv, m) {
    const prov = provider(m.provider);
    if (!prov?.charge) throw Object.assign(new Error("err.provider"), { status: 400 });
    const r = await prov.charge({ invoice: view(inv), method: m, webhookUrl: `${appUrl}/api/pay/${m.provider}/webhook` });
    db.query("INSERT INTO checkouts(id, invoice_id, provider, ref, save, created_at) VALUES (?, ?, ?, ?, 0, ?)").run(newId(), inv.id, m.provider, r.ref, now());
    // The bank answers by a callback; asking for the receipt right away settles it when it is already done.
    try { const ev = await prov.confirm(r.ref); if (ev) await settle(m.provider, ev); } catch (e) { console.error("charge confirm", e.message); }
    const after = db.query("SELECT status FROM invoices WHERE id = ?").get(inv.id);
    return { charged: true, paid: after.status === "paid" };
  }

  /** Money came in (or went back): the invoice, the payment, a saved card, the organization. Idempotent. */
  async function settle(pid, ev) {
    if (!ev) return;
    if (ev.type === "refunded") {
      const pay = db.query("SELECT * FROM payments WHERE provider = ? AND ref = ?").get(pid, ev.ref);
      if (pay && pay.status !== "refunded") { db.query("UPDATE payments SET status = 'refunded' WHERE id = ?").run(pay.id); db.query("UPDATE invoices SET status = 'refunded' WHERE id = ?").run(pay.invoice_id); }
      return;
    }
    if (db.query("SELECT 1 FROM payments WHERE provider = ? AND ref = ?").get(pid, ev.ref)) return;
    const inv = db.query("SELECT * FROM invoices WHERE id = ?").get(ev.invoiceId);
    if (!inv) { console.error("payment for an unknown invoice", pid, ev.invoiceId); return; }
    db.query("INSERT INTO payments(id, invoice_id, provider, ref, amount, currency, status, at) VALUES (?, ?, ?, ?, ?, ?, 'paid', ?)").run(newId(), inv.id, pid, ev.ref, ev.amount ?? inv.total, ev.currency ?? inv.currency, now());
    if (inv.status === "paid") return;
    if (MERCHANT_OF_RECORD.has(pid) && ev.amount && ev.amount > inv.subtotal) db.query("UPDATE invoices SET tax = ?, total = ?, tax_note = 'tax.mor' WHERE id = ?").run(ev.amount - inv.subtotal, ev.amount, inv.id);
    db.query("UPDATE invoices SET status = 'paid', paid_at = ?, provider = ? WHERE id = ?").run(now(), pid, inv.id);
    const ck = db.query("SELECT save FROM checkouts WHERE invoice_id = ? AND provider = ? AND ref = ?").get(inv.id, pid, ev.ref);
    if (ev.method && ck?.save) {
      const mid = newId();
      db.query("INSERT INTO methods(id, account_id, provider, label, data, expires, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(mid, inv.account_id, pid, ev.method.label, box.seal(JSON.stringify(ev.method.data)), ev.method.expires ?? null, now());
      const acc = center.accountOf(inv.account_id);
      if (acc && !acc.default_method) db.query("UPDATE accounts SET default_method = ? WHERE id = ?").run(mid, inv.account_id);
    }
    const fresh = view(db.query("SELECT * FROM invoices WHERE id = ?").get(inv.id));
    if (fresh.kind === "period") await center.paid(fresh);
    notifyPaid(fresh);
  }

  // ---------- letters ----------
  const fmt = (minor, cur) => `${(minor / 100).toFixed(2)} ${cur}`;
  const day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : "—");
  function owner(inv) { return db.query("SELECT email, lang, email_verified_at FROM users WHERE id = ?").get(inv.accountId ?? inv.account_id); }
  function notifyInvoice(inv) {
    const u = owner(inv);
    if (!u?.email) return;
    const v = invoice(inv.id);
    mail.enqueue("invoice", u.email, letter("invoice", u.lang, { no: v.no, org: v.org?.name ?? "", amount: fmt(v.total, v.currency), plan: v.plan ?? "", from: day(v.periodStart), to: day(v.periodEnd), due: day(v.dueAt) }, `${appUrl}/#/invoices/${v.id}`));
  }
  function notifyPaid(v) {
    const u = owner(v);
    if (!u?.email) return;
    mail.enqueue("paid", u.email, letter("paid", u.lang, { no: v.no, org: v.org?.name ?? "", amount: fmt(v.total, v.currency), to: day(v.periodEnd) }, `${appUrl}/#/invoices/${v.id}`));
  }

  // ---------- renewals (hourly) ----------
  /** Invoices for the periods about to start; saved cards are charged, everybody else gets a letter. */
  async function renewals() {
    const t = now();
    const due = db.query("SELECT * FROM orgs WHERE status IN ('active', 'past_due') AND cancel_at_end = 0 AND period_end IS NOT NULL AND period_end - ? < ?").all(t, RENEW_BEFORE);
    for (const o of due) {
      const had = db.query("SELECT * FROM invoices WHERE org_id = ? AND status = 'open' AND kind = 'period'").get(o.id);
      let inv;
      try { inv = issue(o); } catch (e) { console.error("renewal", o.id, e.message); continue; }
      const m = methodFor(o);
      const lastTry = db.query("SELECT max(created_at) t FROM checkouts WHERE invoice_id = ?").get(inv.id).t ?? 0;
      if (m && AUTO_CHARGE.has(m.provider) && t - lastTry > DAY) {
        try { await chargeSaved(reprice(inv, m.provider), m); } catch (e) { console.error("auto charge", o.id, e.message); }
      } else if (!had) notifyInvoice(inv);
    }
  }

  // ---------- the team ----------
  async function consoleApi(req, url, p, M, s, log) {
    const q = url.searchParams;
    if (p === "invoices" && M === "GET") return json({ items: invoices({ status: q.get("status") || undefined, limit: 300 }).filter((i) => !q.get("q") || `${i.no} ${i.org?.name ?? ""} ${i.buyer?.name ?? ""}`.toLowerCase().includes(q.get("q").toLowerCase())) });
    if (p === "payments" && M === "GET") return json({ items: db.query("SELECT p.*, i.no FROM payments p JOIN invoices i ON i.id = p.invoice_id ORDER BY p.at DESC LIMIT 300").all() });
    const mi = p.match(/^invoices\/(\w+)(?:\/(paid|void|refund|send))?$/);
    if (mi) {
      const inv = db.query("SELECT * FROM invoices WHERE id = ?").get(mi[1]);
      if (!inv) return fail(404, "err.notFound");
      if (!mi[2] && M === "GET") return json({ ...view(inv), payout: center.settings().payouts[inv.currency] ?? null });
      if (M !== "POST") return fail(404, "err.notFound");
      const b = await body(req);
      if (mi[2] === "paid") {
        if (inv.status !== "open") return fail(400, "err.invoiceNotOpen");
        await settle("transfer", { type: "paid", invoiceId: inv.id, ref: String(b.ref || `manual-${newId()}`).slice(0, 80), amount: inv.total, currency: inv.currency });
        db.query("UPDATE payments SET by = ? WHERE invoice_id = ? AND provider = 'transfer'").run(s.name, inv.id);
        log(s, "invoice.paid", inv.org_id, { no: inv.no, ref: b.ref });
      }
      if (mi[2] === "void") {
        if (inv.status !== "open") return fail(400, "err.invoiceNotOpen");
        db.query("UPDATE invoices SET status = 'void', note = ? WHERE id = ?").run(String(b.note ?? "").slice(0, 300) || null, inv.id);
        log(s, "invoice.void", inv.org_id, { no: inv.no });
      }
      if (mi[2] === "send") notifyInvoice(inv);
      if (mi[2] === "refund") {
        if (inv.status !== "paid") return fail(400, "err.invoiceNotPaid");
        const pay = db.query("SELECT * FROM payments WHERE invoice_id = ? AND status = 'paid' ORDER BY at DESC LIMIT 1").get(inv.id);
        if (!pay) return fail(400, "err.invoiceNotPaid");
        if (pay.provider !== "transfer") {
          const prov = provider(pay.provider);
          if (!prov) return fail(400, "err.provider");
          try { await prov.refund({ payment: pay }); } catch (e) { return fail(502, "err.providerFailed", { message: e.message }); }
        }
        db.query("UPDATE payments SET status = 'refunded' WHERE id = ?").run(pay.id);
        db.query("UPDATE invoices SET status = 'refunded' WHERE id = ?").run(inv.id);
        log(s, "invoice.refund", inv.org_id, { no: inv.no, provider: pay.provider });
      }
      return json(view(db.query("SELECT * FROM invoices WHERE id = ?").get(inv.id)));
    }
    if (p === "invoices" && M === "POST") {
      // A manual invoice: a setup service, an extra period, a correction.
      const b = await body(req);
      const o = center.orgRow(b.orgId);
      if (!o) return fail(400, "err.notFound");
      const lines = (Array.isArray(b.lines) ? b.lines : []).map((l) => ({ text: String(l.text ?? "").slice(0, 200), amount: Math.round(Number(l.amount) || 0), qty: Math.max(1, Math.round(Number(l.qty) || 1)) })).filter((l) => l.text && l.amount > 0);
      if (!lines.length) return fail(400, "err.lines");
      const row = { buyer: JSON.stringify(buyerOf(o)), seller: JSON.stringify(sellerNow()), lines: JSON.stringify(lines) };
      const pr = priced(row, "transfer");
      const id = newId();
      db.query(`INSERT INTO invoices(id, no, account_id, org_id, currency, lines, subtotal, tax, total, tax_rate, tax_note, export, status, buyer, seller, due_at, created_at, kind, note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, 'manual', ?)`)
        .run(id, nextNo(), o.owner_id, o.id, o.currency, row.lines, pr.subtotal, pr.tax, pr.total, pr.rate, pr.note, pr.export, row.buyer, row.seller, now() + 14 * DAY, now(), String(b.note ?? "").slice(0, 300) || null);
      log(s, "invoice.create", o.id, { lines });
      if (b.send) notifyInvoice(db.query("SELECT * FROM invoices WHERE id = ?").get(id));
      return json(invoice(id));
    }
    return fail(404, "err.notFound");
  }
  const openTotals = () => Object.fromEntries(db.query("SELECT currency, sum(total) t FROM invoices WHERE status = 'open' GROUP BY currency").all().map((r) => [r.currency, r.t]));

  // ---------- routes of the providers ----------
  /** /api/pay/<provider>/webhook and /api/pay/<provider>/return */
  async function payRoutes(req, url, p) {
    const m = p.match(/^pay\/(\w+)\/(webhook|return)$/);
    if (!m) return null;
    const pid = m[1];
    const prov = provider(pid);
    if (m[2] === "webhook" && req.method === "POST") {
      if (!prov) return fail(404, "err.notFound");
      const raw = await req.text();
      try { for (const ev of await prov.webhook(req, raw)) await settle(pid, ev); }
      catch (e) { console.error("webhook", pid, e.message); return fail(400, "err.webhook"); }
      return json({ ok: true });
    }
    if (m[2] === "return" && req.method === "GET") {
      const invId = url.searchParams.get("inv") ?? "";
      const to = url.searchParams.get("to");
      if (prov) {
        try {
          // PayPal sends its order back as ?token=…; the others are looked up by the invoice.
          const ref = url.searchParams.get("token") ?? db.query("SELECT ref FROM checkouts WHERE invoice_id = ? AND provider = ? ORDER BY created_at DESC LIMIT 1").get(invId, pid)?.ref;
          if (ref) await settle(pid, await prov.confirm(ref));
        } catch (e) { console.error("return", pid, e.message); }
      }
      const paid = db.query("SELECT status FROM invoices WHERE id = ?").get(invId)?.status === "paid";
      return redirect(to && /^#\/[\w/?=&.-]*$/.test(to) ? `${appUrl}/${to}${to.includes("?") ? "&" : "?"}paid=${paid ? 1 : 0}` : `${appUrl}/#/invoices/${invId}?paid=${paid ? 1 : 0}`);
    }
    return fail(404, "err.notFound");
  }

  return {
    enabled, providerConf, setProviderConf, providersForOrg, methods, dropMethod, invoices, invoice, issue, payNow, checkout, settle,
    renewals, consoleApi, openTotals, payRoutes, notifyInvoice, buyerOf,
  };
}
