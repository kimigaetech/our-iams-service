// A stand-in for the payment providers, for tests and the demo: the subset of their APIs our adapters use, their
// hosted payment pages (one "Pay" button), and webhooks signed the way each provider signs them (Paddle and Stripe
// HMAC, a PayPal verification endpoint, an RSA signature of Bank of Georgia), so the real checks run.
// Mounted at /mockpay/<provider>/… of the same server.
import { createHmac, generateKeyPairSync, createSign, randomBytes } from "node:crypto";
import { BRAND } from "../../shared/brand.js";

const id = (p) => `${p}_${randomBytes(8).toString("hex")}`;
const dec = (minor) => (minor / 100).toFixed(2);
const j = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export const MOCK_SECRETS = { paddle: "pdl_ntfset_mock", stripe: "whsec_mock", paypalWebhook: "WH-MOCK" };
/** What the demo (or a test) sets in Settings → Payments to use the stand-in. */
export function mockBilling(appUrl, mock) {
  const base = (p) => `${appUrl}/mockpay/${p}`;
  return {
    paddle: { on: true, env: "sandbox", apiKey: "pdl_mock_key", clientToken: "test_mock", webhookSecret: MOCK_SECRETS.paddle, base: base("paddle") },
    bog: { on: true, clientId: "mock", secret: "mock-secret", publicKey: mock.bogPublicKey, base: base("bog"), authBase: base("bog") },
    paypal: { on: true, env: "sandbox", clientId: "mock", secret: "mock-secret", webhookId: MOCK_SECRETS.paypalWebhook, base: base("paypal") },
    stripe: { on: false, secretKey: "sk_test_mock", webhookSecret: MOCK_SECRETS.stripe, base: base("stripe") },
    transfer: { on: true },
  };
}

export function makeMockPay({ appUrl, taxRate = 0.08 }) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const bogPublicKey = publicKey.export({ type: "spki", format: "pem" });
  const st = { paddle: new Map(), stripe: new Map(), paypal: new Map(), bog: new Map() };
  const log = [];
  const hook = async (p, body, headers) => {
    const raw = JSON.stringify(body);
    const r = await fetch(`${appUrl}/api/pay/${p}/webhook`, { method: "POST", body: raw, headers: { "Content-Type": "application/json", ...headers(raw) } }).catch((e) => ({ status: 0, e }));
    log.push({ p, event: body.event_type ?? body.type ?? body.event, status: r.status });
    return r;
  };
  const page = (p, o, amount, cur) => new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p)} · test payment</title>
<style>body{font:15px/1.5 system-ui,sans-serif;background:#f3f2ee;display:grid;place-items:center;min-height:100vh;margin:0}main{background:#fff;border-radius:16px;padding:28px;box-shadow:0 8px 30px #0001;max-width:360px;width:calc(100% - 32px)}h1{font-size:18px;margin:0 0 4px}.a{font-size:30px;font-weight:700;margin:14px 0}.m{color:#666;font-size:13px}button{width:100%;padding:12px;border:0;border-radius:10px;background:#1f6b4e;color:#fff;font-size:15px;cursor:pointer;margin-top:14px}a{display:block;text-align:center;margin-top:12px;color:#666}</style></head>
<body><main><div class="m">${esc({ paddle: "Paddle", stripe: "Stripe", paypal: "PayPal", bog: "Bank of Georgia" }[p])} · test mode</div><h1>${esc(BRAND.name)}</h1><div class="m">${esc(o.text ?? "")}</div><div class="a">${esc(dec(amount))} ${esc(cur)}</div>
<div class="m">Card 4111 1111 1111 1111 · 12/30 · 123</div><form method="post"><button type="submit">Pay</button></form><a href="${esc(o.cancel ?? `${appUrl}/#/`)}">Cancel</a></main></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  const back = (to) => new Response(null, { status: 303, headers: { Location: to } });

  async function handle(req, url) {
    const [p, ...rest] = url.pathname.slice("/mockpay/".length).split("/");
    const path = rest.join("/");
    const M = req.method;
    const text = M === "GET" ? "" : await req.text();
    const bodyJson = () => { try { return JSON.parse(text || "{}"); } catch { return {}; } };

    if (p === "paddle") {
      if (path === "transactions" && M === "POST") {
        const b = bodyJson();
        const it = b.items?.[0]?.price ?? {};
        const t = { id: id("txn"), amount: Number(it.unit_price?.amount ?? 0), currency: it.unit_price?.currency_code, custom: b.custom_data ?? {}, text: it.description, status: "ready", cancel: `${appUrl}/#/invoices/${b.custom_data?.invoice_id ?? ""}` };
        st.paddle.set(t.id, t);
        return j({ data: { id: t.id, status: "ready", checkout: { url: `${appUrl}/mockpay/paddle/pay/${t.id}` } } }, 201);
      }
      if (path === "adjustments" && M === "POST") {
        const b = bodyJson();
        setTimeout(() => void hook("paddle", { event_type: "adjustment.updated", data: { id: id("adj"), action: "refund", status: "approved", transaction_id: b.transaction_id } }, paddleSig), 50);
        return j({ data: { id: id("adj"), status: "pending_approval" } }, 201);
      }
      const m = path.match(/^pay\/(\w+)$/);
      const t = m && st.paddle.get(m[1]);
      if (t && M === "GET") return page("paddle", t, Math.round(t.amount * (1 + taxRate)), t.currency);
      if (t && M === "POST") {
        t.status = "completed";
        const tax = Math.round(t.amount * taxRate);
        await hook("paddle", { event_type: "transaction.completed", data: { id: t.id, status: "completed", currency_code: t.currency, custom_data: t.custom, details: { totals: { subtotal: String(t.amount), tax: String(tax), grand_total: String(t.amount + tax) } } } }, paddleSig);
        return back(`${appUrl}/#/invoices/${t.custom.invoice_id}?paid=1`);
      }
    }
    if (p === "stripe") {
      if (path === "v1/checkout/sessions" && M === "POST") {
        const f = new URLSearchParams(text);
        const s = { id: id("cs"), amount: Number(f.get("line_items[0][price_data][unit_amount]")), currency: f.get("line_items[0][price_data][currency]"), invoiceId: f.get("metadata[invoice_id]"), success: f.get("success_url"), cancel: f.get("cancel_url"), text: f.get("line_items[0][price_data][product_data][name]"), pi: id("pi") };
        st.stripe.set(s.id, s);
        return j({ id: s.id, url: `${appUrl}/mockpay/stripe/pay/${s.id}` });
      }
      if (path === "v1/refunds" && M === "POST") return j({ id: id("re"), status: "succeeded" });
      const m = path.match(/^pay\/(\w+)$/);
      const s = m && st.stripe.get(m[1]);
      if (s && M === "GET") return page("stripe", s, s.amount, s.currency.toUpperCase());
      if (s && M === "POST") {
        await hook("stripe", { type: "checkout.session.completed", data: { object: { id: s.id, payment_status: "paid", payment_intent: s.pi, amount_total: s.amount, currency: s.currency, metadata: { invoice_id: s.invoiceId }, client_reference_id: s.invoiceId } } }, stripeSig);
        return back(s.success);
      }
    }
    if (p === "paypal") {
      if (path === "v1/oauth2/token") return j({ access_token: `A21.${randomBytes(8).toString("hex")}`, token_type: "Bearer", expires_in: 32400 });
      if (path === "v2/checkout/orders" && M === "POST") {
        const b = bodyJson();
        const u = b.purchase_units?.[0] ?? {};
        const ctx = b.payment_source?.paypal?.experience_context ?? {};
        const o = { id: id("ORD").toUpperCase(), status: "CREATED", custom: u.custom_id, amount: u.amount, ret: ctx.return_url, cancel: ctx.cancel_url, text: u.description };
        st.paypal.set(o.id, o);
        return j({ id: o.id, status: "PAYER_ACTION_REQUIRED", links: [{ rel: "payer-action", href: `${appUrl}/mockpay/paypal/pay/${o.id}`, method: "GET" }] }, 201);
      }
      const cap = path.match(/^v2\/checkout\/orders\/(\w+)\/capture$/);
      if (cap && M === "POST") {
        const o = st.paypal.get(cap[1]);
        if (!o || o.status !== "APPROVED") return j({ name: "UNPROCESSABLE_ENTITY", details: [{ issue: "ORDER_NOT_APPROVED" }] }, 422);
        o.status = "COMPLETED";
        o.capture = { id: id("CAP").toUpperCase(), status: "COMPLETED", custom_id: o.custom, amount: o.amount };
        return j({ id: o.id, status: "COMPLETED", purchase_units: [{ payments: { captures: [o.capture] } }] }, 201);
      }
      if (/^v2\/payments\/captures\/\w+\/refund$/.test(path) && M === "POST") return j({ id: id("REF"), status: "COMPLETED" }, 201);
      if (path === "v1/notifications/verify-webhook-signature" && M === "POST") {
        const b = bodyJson();
        return j({ verification_status: b.transmission_sig === "mock-valid" && b.webhook_id === MOCK_SECRETS.paypalWebhook ? "SUCCESS" : "FAILURE" });
      }
      const m = path.match(/^pay\/(\w+)$/);
      const o = m && st.paypal.get(m[1]);
      if (o && M === "GET") return page("paypal", o, Math.round(Number(o.amount.value) * 100), o.amount.currency_code);
      if (o && M === "POST") { o.status = "APPROVED"; return back(`${o.ret}${o.ret.includes("?") ? "&" : "?"}token=${o.id}&PayerID=MOCKPAYER`); }
    }
    if (p === "bog") {
      if (path === "auth/realms/bog/protocol/openid-connect/token") return j({ access_token: `bog.${randomBytes(8).toString("hex")}`, token_type: "Bearer", expires_in: 3600 });
      if (path === "payments/v1/ecommerce/orders" && M === "POST") {
        const b = bodyJson();
        const o = { id: randomBytes(16).toString("hex"), b, status: "created", save: false, text: b.purchase_units?.basket?.[0]?.description, cancel: b.redirect_urls?.fail };
        st.bog.set(o.id, o);
        return j({ id: o.id, _links: { details: { href: `${appUrl}/mockpay/bog/payments/v1/receipt/${o.id}` }, redirect: { href: `${appUrl}/mockpay/bog/pay/${o.id}` } } });
      }
      const cards = path.match(/^payments\/v1\/orders\/(\w+)\/cards$/);
      if (cards && M === "PUT") { const o = st.bog.get(cards[1]); if (o) o.save = true; return new Response(null, { status: 202 }); }
      const child = path.match(/^payments\/v1\/ecommerce\/orders\/(\w+)$/);
      if (child && M === "POST") {
        const parent = st.bog.get(child[1]);
        if (!parent?.save || parent.status !== "completed") return j({ message: "saved card not found" }, 404);
        const o = { id: randomBytes(16).toString("hex"), b: bodyJson(), status: "completed", parent: parent.id };
        st.bog.set(o.id, o);
        setTimeout(() => void bogCallback(o), 30);
        return j({ id: o.id, _links: { details: { href: `${appUrl}/mockpay/bog/payments/v1/receipt/${o.id}` } } });
      }
      const rc = path.match(/^payments\/v1\/receipt\/(\w+)$/);
      if (rc) {
        const o = st.bog.get(rc[1]);
        if (!o) return j({ message: "not found" }, 404);
        const amount = o.b.purchase_units?.total_amount;
        return j({
          order_id: o.id, external_order_id: o.b.external_order_id, order_status: { key: o.status, value: o.status },
          purchase_units: { request_amount: String(amount), transfer_amount: o.status === "completed" ? String(amount) : "0", currency_code: o.b.purchase_units?.currency },
          payment_detail: o.status === "completed" ? { transfer_method: { key: "card" }, payer_identifier: "411111******1111", card_type: "visa", card_expiry_date: "12/30" } : {},
        });
      }
      if (/^payments\/v1\/payment\/refund\/\w+$/.test(path) && M === "POST") return j({ key: "request_received", message: "Refund request received" });
      const m = path.match(/^pay\/(\w+)$/);
      const o = m && st.bog.get(m[1]);
      if (o && M === "GET") return page("bog", o, Math.round(o.b.purchase_units.total_amount * 100), o.b.purchase_units.currency);
      if (o && M === "POST") { o.status = "completed"; await bogCallback(o); return back(o.b.redirect_urls?.success ?? `${appUrl}/#/`); }
    }
    return j({ error: "mock: unknown route", p, path }, 404);
  }

  function paddleSig(raw) {
    const ts = Math.floor(Date.now() / 1000);
    return { "Paddle-Signature": `ts=${ts};h1=${createHmac("sha256", MOCK_SECRETS.paddle).update(`${ts}:${raw}`).digest("hex")}` };
  }
  function stripeSig(raw) {
    const t = Math.floor(Date.now() / 1000);
    return { "Stripe-Signature": `t=${t},v1=${createHmac("sha256", MOCK_SECRETS.stripe).update(`${t}.${raw}`).digest("hex")}` };
  }
  function bogCallback(o) {
    const body = { event: "order_payment", zoned_request_time: new Date().toISOString(), body: { order_id: o.id, external_order_id: o.b.external_order_id, order_status: { key: o.status } } };
    return hook("bog", body, (raw) => { const s = createSign("SHA256"); s.update(raw); return { "Callback-Signature": s.sign(privateKey, "base64") }; });
  }
  /** A webhook as PayPal would send it (used by tests). */
  const paypalWebhook = (event_type, resource) => hook("paypal", { id: id("WH"), event_type, resource }, () => ({ "PAYPAL-TRANSMISSION-SIG": "mock-valid", "PAYPAL-TRANSMISSION-ID": id("t"), "PAYPAL-TRANSMISSION-TIME": new Date().toISOString(), "PAYPAL-AUTH-ALGO": "SHA256withRSA", "PAYPAL-CERT-URL": `${appUrl}/mockpay/paypal/cert.pem` }));

  return { handle, bogPublicKey, state: st, log, paypalWebhook };
}
