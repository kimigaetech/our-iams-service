// Payment providers behind one shape. Our ledger is the source of truth: a provider only takes the money for an
// invoice and tells us that it did (a webhook, or the return of the payer checked against its API).
//   checkout({ invoice, returnUrl, cancelUrl, webhookUrl, save, lang }) → { url, ref }
//   webhook(req, raw)          → [{ type: "paid" | "refunded", invoiceId, ref, amount, currency, method? }]
//   confirm(ref)               → the same event for one checkout or charge, from the provider's API (or null)
//   charge({ invoice, method, webhookUrl }) → { ref }   only where a saved card can be charged (Bank of Georgia)
//   refund({ payment })        → { ok }
// Base URLs can point at the local stand-in (billing/mock.js) for tests and the demo.
import { createHmac, createVerify } from "node:crypto";
import { sameText } from "../secrets.js";
import { BRAND } from "../../shared/brand.js";

const LIVE = {
  paddle: { live: "https://api.paddle.com", sandbox: "https://sandbox-api.paddle.com" },
  stripe: { live: "https://api.stripe.com", sandbox: "https://api.stripe.com" },
  paypal: { live: "https://api-m.paypal.com", sandbox: "https://api-m.sandbox.paypal.com" },
  bog: { live: "https://api.bog.ge", sandbox: "https://api.bog.ge" },
  bogAuth: { live: "https://oauth2.bog.ge", sandbox: "https://oauth2.bog.ge" },
};
const dec = (minor) => (minor / 100).toFixed(2);
const minor = (v) => Math.round(Number(v) * 100);
const fail = (msg) => { throw Object.assign(new Error(msg), { status: 502 }); };
async function call(fetchFn, url, init, what) {
  const r = await fetchFn(url, { ...init, signal: AbortSignal.timeout(30e3) });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!r.ok) fail(`${what}: ${r.status} ${text.slice(0, 300)}`);
  return data;
}

// ---------- Paddle (Billing API): the seller of record ----------
export function paddle(conf, { fetchFn = fetch } = {}) {
  const base = conf.base || LIVE.paddle[conf.env === "live" ? "live" : "sandbox"];
  const h = { Authorization: `Bearer ${conf.apiKey}`, "Content-Type": "application/json" };
  return {
    id: "paddle",
    async checkout({ invoice }) {
      const line = invoice.lines[0] ?? { text: invoice.no };
      const d = await call(fetchFn, `${base}/transactions`, {
        method: "POST", headers: h, body: JSON.stringify({
          items: [{ quantity: 1, price: { description: line.text, name: line.text, unit_price: { amount: String(invoice.subtotal), currency_code: invoice.currency }, product: { name: `${BRAND.name} — ${line.text}`, tax_category: "saas" } } }],
          custom_data: { invoice_id: invoice.id, invoice_no: invoice.no },
        }),
      }, "paddle transaction");
      const url = d?.data?.checkout?.url;
      if (!url) fail("paddle: no checkout url (set the default payment link in Paddle)");
      return { url, ref: d.data.id };
    },
    async webhook(req, raw) {
      const sig = Object.fromEntries((req.headers.get("paddle-signature") ?? "").split(";").map((x) => x.split("=")));
      if (!sig.ts || !sig.h1 || !sameText(createHmac("sha256", conf.webhookSecret).update(`${sig.ts}:${raw}`).digest("hex"), sig.h1)) fail("paddle: bad signature");
      if (Math.abs(Date.now() / 1000 - Number(sig.ts)) > 600) fail("paddle: old event");
      const ev = JSON.parse(raw);
      const t = ev.data ?? {};
      if (ev.event_type === "transaction.completed" && t.custom_data?.invoice_id) {
        return [{ type: "paid", invoiceId: t.custom_data.invoice_id, ref: t.id, amount: Number(t.details?.totals?.grand_total ?? 0), currency: t.currency_code, taxNote: "tax.mor" }];
      }
      if (ev.event_type === "adjustment.updated" && t.action === "refund" && t.status === "approved") return [{ type: "refunded", ref: t.transaction_id }];
      return [];
    },
    async confirm() { return null; },
    async refund({ payment }) {
      await call(fetchFn, `${base}/adjustments`, { method: "POST", headers: h, body: JSON.stringify({ action: "refund", type: "full", transaction_id: payment.ref, reason: "Refund requested" }) }, "paddle refund");
      return { ok: true, pending: true };
    },
  };
}

// ---------- Stripe (Checkout Sessions); off by default ----------
export function stripe(conf, { fetchFn = fetch } = {}) {
  const base = conf.base || LIVE.stripe.live;
  const form = (o, prefix = "", out = new URLSearchParams()) => {
    for (const [k, v] of Object.entries(o)) {
      const key = prefix ? `${prefix}[${k}]` : k;
      if (v && typeof v === "object") form(v, key, out); else if (v !== undefined && v !== null) out.append(key, String(v));
    }
    return out;
  };
  const h = { Authorization: `Bearer ${conf.secretKey}`, "Content-Type": "application/x-www-form-urlencoded" };
  return {
    id: "stripe",
    async checkout({ invoice, returnUrl, cancelUrl }) {
      const d = await call(fetchFn, `${base}/v1/checkout/sessions`, {
        method: "POST", headers: h, body: form({
          mode: "payment", success_url: returnUrl, cancel_url: cancelUrl, client_reference_id: invoice.id,
          metadata: { invoice_id: invoice.id }, payment_intent_data: { metadata: { invoice_id: invoice.id } },
          line_items: { 0: { quantity: 1, price_data: { currency: invoice.currency.toLowerCase(), unit_amount: invoice.total, product_data: { name: invoice.lines[0]?.text ?? invoice.no } } } },
        }).toString(),
      }, "stripe session");
      return { url: d.url, ref: d.id };
    },
    async webhook(req, raw) {
      const sig = Object.fromEntries((req.headers.get("stripe-signature") ?? "").split(",").map((x) => x.split("=")));
      if (!sig.t || !sig.v1 || !sameText(createHmac("sha256", conf.webhookSecret).update(`${sig.t}.${raw}`).digest("hex"), sig.v1)) fail("stripe: bad signature");
      if (Math.abs(Date.now() / 1000 - Number(sig.t)) > 600) fail("stripe: old event");
      const ev = JSON.parse(raw);
      const o = ev.data?.object ?? {};
      if (ev.type === "checkout.session.completed" && o.payment_status === "paid") return [{ type: "paid", invoiceId: o.metadata?.invoice_id ?? o.client_reference_id, ref: o.payment_intent, amount: o.amount_total, currency: String(o.currency).toUpperCase() }];
      if (ev.type === "charge.refunded") return [{ type: "refunded", ref: o.payment_intent }];
      return [];
    },
    async confirm() { return null; },
    async refund({ payment }) {
      await call(fetchFn, `${base}/v1/refunds`, { method: "POST", headers: h, body: new URLSearchParams({ payment_intent: payment.ref }).toString() }, "stripe refund");
      return { ok: true };
    },
  };
}

// ---------- PayPal (Orders v2): approve, then we capture on return ----------
export function paypal(conf, { fetchFn = fetch } = {}) {
  const base = conf.base || LIVE.paypal[conf.env === "live" ? "live" : "sandbox"];
  let tok = { value: "", until: 0 };
  async function token() {
    if (tok.until > Date.now()) return tok.value;
    const d = await call(fetchFn, `${base}/v1/oauth2/token`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${conf.clientId}:${conf.secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" }, "paypal token");
    tok = { value: d.access_token, until: Date.now() + (Number(d.expires_in) - 60) * 1000 };
    return tok.value;
  }
  const h = async () => ({ Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" });
  const captured = (c) => c && { type: "paid", invoiceId: c.custom_id, ref: c.id, amount: minor(c.amount?.value), currency: c.amount?.currency_code };
  return {
    id: "paypal",
    async checkout({ invoice, returnUrl, cancelUrl }) {
      const d = await call(fetchFn, `${base}/v2/checkout/orders`, {
        method: "POST", headers: await h(), body: JSON.stringify({
          intent: "CAPTURE",
          purchase_units: [{ reference_id: invoice.id, custom_id: invoice.id, invoice_id: invoice.no, description: invoice.lines[0]?.text?.slice(0, 120), amount: { currency_code: invoice.currency, value: dec(invoice.total) } }],
          payment_source: { paypal: { experience_context: { return_url: returnUrl, cancel_url: cancelUrl, user_action: "PAY_NOW", brand_name: BRAND.name.slice(0, 127), shipping_preference: "NO_SHIPPING" } } },
        }),
      }, "paypal order");
      const url = (d.links ?? []).find((l) => l.rel === "payer-action" || l.rel === "approve")?.href;
      if (!url) fail("paypal: no approval link");
      return { url, ref: d.id };
    },
    /** The payer came back with ?token=<order>: capture it. */
    async confirm(orderId) {
      const d = await call(fetchFn, `${base}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, { method: "POST", headers: await h(), body: "{}" }, "paypal capture");
      if (d.status !== "COMPLETED") return null;
      return captured(d.purchase_units?.[0]?.payments?.captures?.[0]);
    },
    async webhook(req, raw) {
      const ev = JSON.parse(raw);
      const v = await call(fetchFn, `${base}/v1/notifications/verify-webhook-signature`, {
        method: "POST", headers: await h(), body: JSON.stringify({
          auth_algo: req.headers.get("paypal-auth-algo"), cert_url: req.headers.get("paypal-cert-url"), transmission_id: req.headers.get("paypal-transmission-id"),
          transmission_sig: req.headers.get("paypal-transmission-sig"), transmission_time: req.headers.get("paypal-transmission-time"), webhook_id: conf.webhookId, webhook_event: ev,
        }),
      }, "paypal verify");
      if (v?.verification_status !== "SUCCESS") fail("paypal: bad signature");
      if (ev.event_type === "PAYMENT.CAPTURE.COMPLETED") return [captured(ev.resource)];
      if (ev.event_type === "PAYMENT.CAPTURE.REFUNDED") return [{ type: "refunded", ref: ev.resource?.id }];
      return [];
    },
    async refund({ payment }) {
      await call(fetchFn, `${base}/v2/payments/captures/${encodeURIComponent(payment.ref)}/refund`, { method: "POST", headers: await h(), body: "{}" }, "paypal refund");
      return { ok: true };
    },
  };
}

// ---------- Bank of Georgia (Payments API): cards in GEL, saved cards for renewals ----------
export function bog(conf, { fetchFn = fetch } = {}) {
  const base = conf.base || LIVE.bog.live;
  const authBase = conf.authBase || conf.base || LIVE.bogAuth.live;
  let tok = { value: "", until: 0 };
  async function token() {
    if (tok.until > Date.now()) return tok.value;
    const d = await call(fetchFn, `${authBase}/auth/realms/bog/protocol/openid-connect/token`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${conf.clientId}:${conf.secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" }, "bog token");
    tok = { value: d.access_token, until: Date.now() + (Number(d.expires_in) - 60) * 1000 };
    return tok.value;
  }
  const h = async (lang) => ({ Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", "Accept-Language": lang === "ka" ? "ka" : "en" });
  const order = (invoice, webhookUrl, extra = {}) => ({
    callback_url: webhookUrl, external_order_id: invoice.id,
    purchase_units: { currency: invoice.currency, total_amount: Number(dec(invoice.total)), basket: [{ quantity: 1, unit_price: Number(dec(invoice.total)), product_id: invoice.no, description: invoice.lines[0]?.text?.slice(0, 120) }] },
    ...extra,
  });
  /** The receipt of an order: the only answer we trust about its state. */
  async function receipt(orderId) {
    const r = await call(fetchFn, `${base}/payments/v1/receipt/${encodeURIComponent(orderId)}`, { headers: await h() }, "bog receipt");
    if (r?.order_status?.key !== "completed") return null;
    const pd = r.payment_detail ?? {};
    return {
      type: "paid", invoiceId: r.external_order_id, ref: r.order_id, amount: minor(r.purchase_units?.transfer_amount ?? r.purchase_units?.request_amount), currency: r.purchase_units?.currency_code,
      method: pd.payer_identifier ? { label: `${String(pd.card_type ?? "card").toUpperCase()} ${pd.payer_identifier}`, data: { parentOrderId: r.order_id }, expires: pd.card_expiry_date ?? null } : null,
    };
  }
  return {
    id: "bog",
    async checkout({ invoice, returnUrl, cancelUrl, webhookUrl, save, lang }) {
      const d = await call(fetchFn, `${base}/payments/v1/ecommerce/orders`, { method: "POST", headers: await h(lang), body: JSON.stringify(order(invoice, webhookUrl, { redirect_urls: { success: returnUrl, fail: cancelUrl } })) }, "bog order");
      if (save) await call(fetchFn, `${base}/payments/v1/orders/${encodeURIComponent(d.id)}/cards`, { method: "PUT", headers: await h(lang) }, "bog save card");
      const url = d?._links?.redirect?.href;
      if (!url) fail("bog: no redirect link");
      return { url, ref: d.id };
    },
    confirm: receipt,
    /** A callback: its signature (when the bank's key is set), then the receipt from the API. */
    async webhook(req, raw) {
      if (conf.publicKey) {
        const v = createVerify("SHA256");
        v.update(raw);
        if (!v.verify(conf.publicKey, req.headers.get("callback-signature") ?? "", "base64")) fail("bog: bad signature");
      }
      const ev = JSON.parse(raw);
      if (ev.event !== "order_payment" || !ev.body?.order_id) return [];
      const r = await receipt(ev.body.order_id);
      return r ? [r] : [];
    },
    async charge({ invoice, method, webhookUrl }) {
      const d = await call(fetchFn, `${base}/payments/v1/ecommerce/orders/${encodeURIComponent(method.data.parentOrderId)}`, { method: "POST", headers: await h(), body: JSON.stringify(order(invoice, webhookUrl)) }, "bog charge");
      return { ref: d.id };
    },
    async refund({ payment }) {
      await call(fetchFn, `${base}/payments/v1/payment/refund/${encodeURIComponent(payment.ref)}`, { method: "POST", headers: await h(), body: JSON.stringify({ amount: Number(dec(payment.amount)) }) }, "bog refund");
      return { ok: true };
    },
  };
}

export const FACTORIES = { paddle, stripe, paypal, bog };
/** Settings of each provider; secrets are sealed in the center's config. */
export const PROVIDER_FIELDS = {
  paddle: { env: "sandbox", apiKey: "", clientToken: "", webhookSecret: "" },
  bog: { clientId: "", secret: "", publicKey: "" },
  paypal: { env: "sandbox", clientId: "", secret: "", webhookId: "" },
  stripe: { secretKey: "", webhookSecret: "" },
  transfer: {},
};
export const SECRET_FIELDS = new Set(["apiKey", "webhookSecret", "secret", "secretKey"]);
export const REQUIRED = { paddle: ["apiKey", "webhookSecret"], bog: ["clientId", "secret"], paypal: ["clientId", "secret", "webhookId"], stripe: ["secretKey", "webhookSecret"], transfer: [] };
