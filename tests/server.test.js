// The real server on a temporary database: the first start, sign-up rules and approval, accounts made by an
// administrator, the second factor (e-mail, authenticator), password reset, support, tokens and webhooks.
// Mail runs in "log" mode, so letters are read back from the administrators' mail log.
import { test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codeAt, stepOf } from "../server/totp.js";

const PORT = 18000 + Math.floor(Math.random() * 2000);
const BASE = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), "iams-"));
let proc;

beforeAll(async () => {
  // The running bun itself: "bun" may resolve to a bun.cmd shim on Windows, and killing the shim leaves the server.
  proc = Bun.spawn([process.execPath, "server/main.js"], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, APP_URL: BASE }, stdout: "pipe", stderr: "pipe" });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch { /* starting */ } await Bun.sleep(100); }
  throw new Error("server did not start");
});
afterAll(() => { proc?.kill(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold the file */ } });

/** A client with its own cookie jar. */
function client() {
  let cookie = "";
  const call = async (method, path, b, headers = {}) => {
    const r = await fetch(`${BASE}/api/${path}`, { method, redirect: "manual", headers: { "Content-Type": "application/json", Cookie: cookie, ...headers }, body: method === "GET" ? undefined : JSON.stringify(b ?? {}) });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    const data = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
    return { status: r.status, data, headers: r.headers };
  };
  return { call, get: (p, h) => call("GET", p, undefined, h), post: (p, b, h) => call("POST", p, b, h), put: (p, b) => call("PUT", p, b), patch: (p, b) => call("PATCH", p, b), del: (p) => call("DELETE", p) };
}
const STRONG = "Mtatsminda-cable-car-1905";
const mails = async (admin, to) => (await admin.get("admin/mail/log")).data.items.filter((m) => m.to_addr === to);
const lastMail = async (admin, to) => (await mails(admin, to))[0];
const linkIn = (mail, re) => mail.text.match(re)[1];

let admin;
test("the first start makes the administrator; sign-up waits for approval and a confirmed e-mail", async () => {
  expect((await (await fetch(`${BASE}/api/config`)).json()).auth.first).toBe(true);
  admin = client();
  expect((await admin.post("auth/signup", { login: "nino", password: "short1A", name: "Nino" })).data.error).toBe("err.passwordPolicy");
  expect((await admin.post("auth/signup", { login: "nino", password: STRONG, name: "Nino Beridze", instance: { name: "Batumi Market", currency: "GEL" } })).status).toBe(200);
  const me = (await admin.get("auth/me")).data;
  expect([me.user.kind, me.name, me.pending, me.gates]).toEqual(["admin", "Batumi Market", false, []]);
  expect((await admin.post("books/sites", { name: { en: "Store 1" }, code: "S1" })).status).toBe(200);
  expect((await (await fetch(`${BASE}/api/config`)).json()).auth.first).toBe(false);

  // Sign-up rules: an e-mail is required, new accounts get "Store staff" after approval.
  expect((await admin.put("admin/auth", { signup: true, require: { email: true, telegram: false }, template: "store", autoApprove: false, emailMode: "soft" })).status).toBe(200);
  const mariam = client();
  expect((await mariam.post("auth/signup", { login: "mariam", password: STRONG, name: "Mariam" })).data.error).toBe("err.emailRequired");
  expect((await mariam.post("auth/signup", { login: "nino", email: "x@example.ge", password: STRONG, name: "X" })).data.error).toBe("err.loginTaken");
  expect((await mariam.post("auth/signup", { login: "mariam", email: "mariam@example.ge", password: STRONG, name: "Mariam" })).status).toBe(200);
  let mm = (await mariam.get("auth/me")).data;
  expect([mm.user.kind, mm.pending, mm.gates]).toEqual(["staff", true, ["email"]]);
  expect((await mariam.get("books/units")).data.error).toBe("err.pending");
  expect((await mariam.get("books/boot")).status).toBe(200);
  // The administrators see the sign-up in the bell and approve it with the template.
  expect((await admin.get("books/notices")).data.items.some((n) => n.kind === "signup_pending")).toBe(true);
  const ap = await admin.patch(`books/members/${mm.user.id}`, { approve: true });
  expect([ap.data.pending, ap.data.perms]).toEqual([false, ["request"]]);
  expect((await lastMail(admin, "mariam@example.ge")).kind).toBe("approved");
  // Approved, but the address is not confirmed yet.
  expect((await mariam.get("books/units")).data.error).toBe("err.notYet");
  const verify = (await mails(admin, "mariam@example.ge")).find((m) => m.kind === "verify");
  expect((await fetch(`${BASE}/api/auth/verify?t=${linkIn(verify, /verify\?t=(\S+)/)}`, { redirect: "manual" })).status).toBe(302);
  mm = (await mariam.get("auth/me")).data;
  expect(mm.gates).toEqual([]);
  expect((await mariam.get("books/units")).status).toBe(200);
  // Store staff may report a problem but not operate or reach settings.
  expect((await mariam.post("books/ops", { kind: "receive" })).data.error).toBe("err.forbidden");
  expect((await mariam.get("admin/config")).status).toBe(403);
}, 30000);

test("accounts made by an administrator: a password or an invitation; blocking and removal", async () => {
  const lev = await admin.post("books/members", { login: "levan", name: "Levan", template: "storekeeper", password: STRONG });
  expect(lev.data.perms).toContain("receive");
  expect(lev.data.inviteUrl).toBe(null);
  const lc = client();
  expect((await lc.post("auth/signin", { login: "levan", password: STRONG })).status).toBe(200);
  expect((await lc.get("auth/me")).data.user.perms).toContain("transfer");

  const inv = await admin.post("books/members", { login: "davit", name: "Davit", template: "technician", email: "davit@example.ge", sendInvite: true });
  expect(inv.data.inviteUrl).toContain("/#/invite?t=");
  expect((await lastMail(admin, "davit@example.ge")).kind).toBe("invite");
  const token = inv.data.inviteUrl.split("t=")[1];
  const dc = client();
  expect((await dc.get(`auth/invite?t=${token}`)).data.login).toBe("davit");
  expect((await dc.post("auth/invite", { token, name: "Davit A", password: STRONG })).status).toBe(200);
  // An invitation by e-mail confirms the address.
  expect((await dc.get("auth/me")).data.user.verified).toBe(true);

  // Blocking signs the person out everywhere; removal frees the login.
  expect((await admin.patch(`books/members/${lev.data.id}`, { active: false })).status).toBe(200);
  expect((await lc.get("auth/me")).status).toBe(401);
  expect((await client().post("auth/signin", { login: "levan", password: STRONG })).data.error).toBe("err.signin");
  expect((await admin.del(`books/members/${lev.data.id}`)).status).toBe(200);
  expect((await admin.post("books/members", { login: "levan", name: "Levan 2", password: STRONG })).status).toBe(200);
  // The last administrator stays.
  const me = (await admin.get("auth/me")).data.user;
  expect((await admin.patch(`books/members/${me.id}`, { kind: "staff" })).data.error).toBe("err.selfKind");
}, 30000);

test("second factor: an authenticator with recovery codes, a code by e-mail, required for everybody", async () => {
  // The administrator sets up an authenticator app.
  const st = await admin.post("auth/2fa/setup", { method: "totp" });
  expect(st.data.url).toContain("otpauth://totp/");
  expect((await admin.post("auth/2fa/confirm", { challenge: st.data.challenge, code: "000000" })).data.error).toBe("err.code");
  const ok = await admin.post("auth/2fa/confirm", { challenge: st.data.challenge, code: codeAt(st.data.secret, stepOf()) });
  expect(ok.data.recovery).toHaveLength(10);
  // The next sign-in asks for a code of the app; an old code does not work twice.
  const a2 = client();
  const s1 = await a2.post("auth/signin", { login: "nino", password: STRONG });
  expect([s1.data.twofa, s1.data.method]).toEqual([true, "totp"]);
  expect((await a2.post("auth/2fa", { challenge: s1.data.challenge, code: codeAt(st.data.secret, stepOf()) })).data.error).toBe("err.code");
  // A recovery code works once.
  expect((await a2.post("auth/2fa", { challenge: s1.data.challenge, code: ok.data.recovery[0], recovery: true })).status).toBe(200);
  expect((await a2.get("auth/me")).data.session.strong).toBe(true);
  const a3 = client();
  const s3 = await a3.post("auth/signin", { login: "nino", password: STRONG });
  expect((await a3.post("auth/2fa", { challenge: s3.data.challenge, code: ok.data.recovery[0], recovery: true })).data.error).toBe("err.code");

  // A code by e-mail for an account with a confirmed address.
  const dc = client();
  await dc.post("auth/signin", { login: "davit", password: STRONG });
  const se = await dc.post("auth/2fa/setup", { method: "email" });
  const code = (await lastMail(admin, "davit@example.ge")).text.match(/\b\d{6}\b/)[0];
  expect((await dc.post("auth/2fa/confirm", { challenge: se.data.challenge, code })).data.recovery).toHaveLength(10);
  const d2 = client();
  const sd = await d2.post("auth/signin", { login: "davit@example.ge", password: STRONG });
  expect(sd.data.method).toBe("email");

  // Required for everybody: a session without a code is stopped; it may still set a method up.
  expect((await admin.put("books/settings", { security: { require2fa: true } })).status).toBe(200);
  const lc = client();
  await lc.post("auth/signin", { login: "levan", password: STRONG });
  expect((await lc.get("auth/me")).data.need2fa).toBe(true);
  expect((await lc.get("books/units")).data.error).toBe("err.need2fa");
  const ls = await lc.post("auth/2fa/setup", { method: "totp" });
  await lc.post("auth/2fa/confirm", { challenge: ls.data.challenge, code: codeAt(ls.data.secret, stepOf()) });
  expect((await lc.get("books/units")).status).toBe(200);
  expect((await admin.put("books/settings", { security: { require2fa: false } })).status).toBe(200);
}, 30000);

test("a forgotten password: by e-mail, the same answer for unknown addresses, a link from an administrator", async () => {
  const anon = client();
  expect((await anon.post("auth/forgot", { channel: "email", email: "nobody@example.ge" })).status).toBe(200);
  expect((await anon.post("auth/forgot", { channel: "telegram", login: "mariam" })).status).toBe(200);
  expect((await anon.post("auth/forgot", { channel: "email", email: "mariam@example.ge" })).status).toBe(200);
  const reset = linkIn(await lastMail(admin, "mariam@example.ge"), /reset\?t=(\S+)/);
  expect((await anon.post("auth/reset", { token: reset, password: "weak" })).data.error).toBe("err.passwordPolicy");
  expect((await anon.post("auth/reset", { token: reset, password: `${STRONG}-new` })).data.login).toBe("mariam");
  expect((await client().post("auth/signin", { login: "mariam", password: `${STRONG}-new` })).status).toBe(200);

  // An account without e-mail or Telegram: the administrator hands over a link.
  const acc = (await admin.get("admin/accounts")).data.items.find((a) => a.login === "levan");
  const r = await admin.post(`admin/accounts/${acc.id}/reset`);
  const t = r.data.resetUrl.split("t=")[1];
  expect((await anon.post("auth/reset", { token: t, password: `${STRONG}-2` })).status).toBe(200);
}, 30000);

test("support: a guest writes, the administrators answer, the answer goes back by e-mail", async () => {
  expect((await admin.put("admin/support", { whatsapp: "+995 555 00 11 22", email: "support@example.ge" })).status).toBe(200);
  const guest = client();
  expect((await guest.get("support/conf")).data.whatsapp).toBe("+995555001122");
  const th = await guest.post("support/threads", { name: "Salome", contact: "+995 599 12 34 56", email: "salome@example.ge", text: "I forgot my password and have no e-mail on the account." });
  expect(th.data.no).toBe("S-1");
  expect(th.data.token).toBeTruthy();
  // Only the author (by token) and the administrators read it.
  expect((await client().get(`support/threads/${th.data.id}`)).status).toBe(404);
  const mine = await guest.get(`support/threads/${th.data.id}`, { "X-Support-Token": th.data.token });
  expect(mine.data.messages).toHaveLength(1);
  // The administrators: the inbox, the bell, the support address.
  const inbox = await admin.get("support/inbox");
  expect(inbox.data.items[0].waiting).toBe(true);
  expect((await admin.get("books/notices")).data.items.some((n) => n.kind === "support_new")).toBe(true);
  expect((await lastMail(admin, "support@example.ge")).kind).toBe("support");
  expect((await admin.post(`support/threads/${th.data.id}/messages`, { text: "Here is a link to set a new password." })).status).toBe(200);
  expect((await lastMail(admin, "salome@example.ge")).text).toContain("Here is a link");
  const after = await guest.get(`support/threads/${th.data.id}`, { "X-Support-Token": th.data.token });
  expect(after.data.status).toBe("answered");
  expect(after.data.messages.map((m) => m.side)).toEqual(["user", "staff"]);
}, 30000);

test("CSRF guard and health", async () => {
  const r = await fetch(`${BASE}/api/auth/signin`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" });
  expect(r.status).toBe(415);
  const o = await fetch(`${BASE}/api/auth/signin`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://evil.example" }, body: "{}" });
  expect(o.status).toBe(403);
  expect((await (await fetch(`${BASE}/api/health`)).json()).ok).toBe(true);
});

test("sample data, API tokens with permissions, webhooks", async () => {
  expect((await admin.post("books/sample", {})).status).toBe(200);
  expect((await admin.get("books/units?limit=1")).data.total).toBeGreaterThan(100);
  const tk = await admin.post("integrations/tokens", { name: "ERP", perms: [], days: 30 });
  expect(tk.data.token).toMatch(/^iams_/);
  const v1 = (path, init = {}) => fetch(`${BASE}/api/v1/${path}`, { ...init, headers: { Authorization: `Bearer ${tk.data.token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const r = await v1("units?limit=2");
  expect(r.status).toBe(200);
  expect((await r.json()).items).toHaveLength(2);
  // A token without permissions cannot write.
  expect((await v1("sites", { method: "POST", body: JSON.stringify({ name: { en: "X" } }) })).status).toBe(403);
  expect((await fetch(`${BASE}/api/v1/units`, { headers: { Authorization: "Bearer iams_wrong" } })).status).toBe(401);
  const list = await admin.get("integrations/tokens");
  await admin.del(`integrations/tokens/${list.data.items[0].id}`);
  expect((await v1("units?limit=1")).status).toBe(401);
  // Webhooks never point into the server's own network.
  expect((await admin.post("integrations/hooks", { url: "http://127.0.0.1:8080/x", events: ["op.created"] })).data.error).toBe("err.hookPrivate");
  expect((await admin.post("integrations/hooks", { url: "ftp://example.com/x" })).data.error).toBe("err.hookUrl");
  // The sample goes away in one step.
  expect((await admin.post("books/sample", { action: "remove" })).data.removed).toBeGreaterThan(100);
}, 60000);
