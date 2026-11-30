// Secrets at rest (DKIM key, OAuth client secrets, SMTP password, PIN codes of SIM cards…): AES-256-GCM.
// The key: SECRET_KEY (base64 of 32 bytes) or DATA_DIR/secret.key, created on the first start.
import { createCipheriv, createDecipheriv, randomBytes, createHash, createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";

export function makeBox(dataDir) {
  let key;
  if (process.env.SECRET_KEY) key = Buffer.from(process.env.SECRET_KEY, "base64");
  else {
    const f = join(dataDir, "secret.key");
    if (!existsSync(f)) {
      writeFileSync(f, randomBytes(32).toString("base64"));
      try { chmodSync(f, 0o600); } catch { /* Windows: no POSIX modes */ }
    }
    key = Buffer.from(readFileSync(f, "utf8").trim(), "base64");
  }
  if (key.length !== 32) throw new Error("SECRET_KEY must be 32 bytes in base64");
  return {
    seal(text) {
      if (text == null || text === "") return "";
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const ct = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
      return `v1:${Buffer.concat([iv, ct, c.getAuthTag()]).toString("base64")}`;
    },
    open(sealed) {
      if (!sealed) return "";
      if (!sealed.startsWith("v1:")) return "";
      const b = Buffer.from(sealed.slice(3), "base64");
      const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(b.length - 16));
      return Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString("utf8");
    },
  };
}

/** Tokens are stored as their SHA-256: a copy of the database does not hand out working links. */
export const hashToken = (t) => createHash("sha256").update(String(t)).digest("hex");
export const randomToken = (bytes = 24) => randomBytes(bytes).toString("base64url");
export function sameText(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** A signed payload for another process holding the same key: base64url(JSON) + "." + HMAC-SHA256. */
export function signPayload(secret, data) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}
/** The data of a signed payload, or null when the signature does not match. */
export function verifySigned(secret, token) {
  const [body, sig] = String(token ?? "").split(".");
  if (!body || !sig) return null;
  if (!sameText(createHmac("sha256", secret).update(body).digest("base64url"), sig)) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
}
/** HMAC-SHA256 in hex, for signatures of requests between the center and the cells. */
export const hmacHex = (secret, text) => createHmac("sha256", secret).update(text).digest("hex");
