// One-time codes of an authenticator app (RFC 6238: HMAC-SHA1, 30-second steps, 6 digits) and recovery
// codes for the day the phone is lost.
import { createHmac, randomBytes } from "node:crypto";
import { hashToken } from "./secrets.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32(buf) {
  let bits = 0, value = 0, out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}
export function unbase32(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of String(text).toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const newSecret = () => base32(randomBytes(20));

/** The code of a time step. */
export function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
export const stepOf = (ms = Date.now()) => Math.floor(ms / 30000);

/**
 * Checks a code against the current step and one step either side (clocks drift). Returns the step it
 * matched, or 0; a step at or before `lastStep` is refused, so a code works once.
 */
export function check(secret, code, lastStep = 0, now = Date.now()) {
  const c = String(code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return 0;
  const s = stepOf(now);
  for (const st of [s, s - 1, s + 1]) if (st > lastStep && codeAt(secret, st) === c) return st;
  return 0;
}

/** The address an authenticator app reads from the QR code. */
export const otpauthUrl = (secret, account, issuer) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

/** Ten recovery codes: shown once, kept as hashes. */
export function recoveryCodes() {
  const codes = Array.from({ length: 10 }, () => base32(randomBytes(5)).toLowerCase().replace(/(.{4})(.{4})/, "$1-$2"));
  return { codes, hashes: codes.map((c) => hashToken(c.replace(/-/g, ""))) };
}
export const recoveryHash = (code) => hashToken(String(code ?? "").toLowerCase().replace(/[^a-z2-7]/g, ""));
