// Sign-in with Google and Microsoft: OpenID Connect, authorization code with PKCE. The provider's answer is
// read from its userinfo endpoint over TLS with the access token, so no ID token signature has to be checked.
import { createHash } from "node:crypto";
import { randomToken } from "./secrets.js";

export const PROVIDERS = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    userinfo: "https://openidconnect.googleapis.com/v1/userinfo",
    scope: "openid email profile",
    // Google says whether the address is verified.
    claims: (u) => ({ sub: u.sub, email: u.email?.toLowerCase() ?? null, verified: u.email_verified === true, name: u.name || u.email }),
  },
  microsoft: {
    authorize: (tenant) => `https://login.microsoftonline.com/${tenant || "common"}/oauth2/v2.0/authorize`,
    token: (tenant) => `https://login.microsoftonline.com/${tenant || "common"}/oauth2/v2.0/token`,
    userinfo: "https://graph.microsoft.com/oidc/userinfo",
    scope: "openid email profile",
    // Microsoft does not promise the address is verified: it never links to an existing account by e-mail.
    claims: (u) => ({ sub: u.sub, email: (u.email || u.preferred_username || "").toLowerCase() || null, verified: false, name: u.name || u.email || u.preferred_username }),
  },
};

export const DEFAULT_OAUTH = {
  google: { on: false, clientId: "", secret: "" },
  microsoft: { on: false, clientId: "", secret: "", tenant: "common" },
};

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const urlOf = (v, tenant) => (typeof v === "function" ? v(tenant) : v);

/** The URL to send the browser to, and what to remember until it comes back. */
export function startUrl(name, conf, redirectUri) {
  const p = PROVIDERS[name];
  const state = randomToken(18), verifier = randomToken(32), nonce = randomToken(12);
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const q = new URLSearchParams({
    client_id: conf.clientId, response_type: "code", redirect_uri: redirectUri, scope: p.scope,
    state, nonce, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account",
  });
  return { url: `${urlOf(p.authorize, conf.tenant)}?${q}`, state, verifier };
}

/** Code → claims { sub, email, verified, name }; throws with a short reason. */
export async function finish(name, conf, secret, redirectUri, code, verifier, fetchFn = fetch) {
  const p = PROVIDERS[name];
  const tr = await fetchFn(urlOf(p.token, conf.tenant), {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: conf.clientId, client_secret: secret, code_verifier: verifier }),
    signal: AbortSignal.timeout(10000),
  });
  const tok = await tr.json().catch(() => ({}));
  if (!tr.ok || !tok.access_token) throw new Error(`token: ${tok.error ?? tr.status}`);
  const ur = await fetchFn(p.userinfo, { headers: { Authorization: `Bearer ${tok.access_token}`, Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  const info = await ur.json().catch(() => ({}));
  if (!ur.ok || !info.sub) throw new Error(`userinfo: ${ur.status}`);
  return p.claims(info);
}
