// Codes of an authenticator app against the test vectors of RFC 6238 (SHA-1), and recovery codes.
import { test, expect } from "bun:test";
import { base32, unbase32, codeAt, check, otpauthUrl, recoveryCodes, recoveryHash } from "../server/totp.js";

const SECRET = base32(Buffer.from("12345678901234567890"));

test("RFC 6238 vectors, the last 6 digits", () => {
  expect(SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  expect(unbase32(SECRET).toString()).toBe("12345678901234567890");
  for (const [t, code] of [[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"]]) {
    expect(codeAt(SECRET, Math.floor(t / 30))).toBe(code);
  }
});

test("a code works within one step either side, and once", () => {
  const now = 1111111109 * 1000;
  const step = check(SECRET, "081804", 0, now);
  expect(step).toBe(Math.floor(1111111109 / 30));
  expect(check(SECRET, "081804", step, now)).toBe(0);
  expect(check(SECRET, codeAt(SECRET, step + 1), 0, now)).toBe(step + 1);
  expect(check(SECRET, codeAt(SECRET, step + 3), 0, now)).toBe(0);
  expect(check(SECRET, "12345", 0, now)).toBe(0);
});

test("the address for the app and recovery codes", () => {
  expect(otpauthUrl(SECRET, "nino", "IAMS")).toBe("otpauth://totp/IAMS%3Anino?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=IAMS&algorithm=SHA1&digits=6&period=30");
  const { codes, hashes } = recoveryCodes();
  expect(codes).toHaveLength(10);
  expect(new Set(codes).size).toBe(10);
  expect(codes[0]).toMatch(/^[a-z2-7]{4}-[a-z2-7]{4}$/);
  expect(recoveryHash(codes[3].toUpperCase())).toBe(hashes[3]);
  expect(recoveryHash(codes[3].replace("-", " "))).toBe(hashes[3]);
});
