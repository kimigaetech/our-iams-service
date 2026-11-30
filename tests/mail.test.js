// Mail building blocks: message, DKIM signature, dot-stuffing; the password policy.
import { test, expect } from "bun:test";
import { buildMessage, textOf, encodeWords } from "../server/mail/message.js";
import { dkimSign, dkimVerify, newDkimKey } from "../server/mail/dkim.js";
import { dotStuff } from "../server/mail/smtp.js";
import { checkPassword, entropy } from "../shared/password.js";

test("a signed message verifies, a changed one does not", () => {
  const k = newDkimKey();
  const msg = buildMessage({ from: { address: "noreply@iams.localhost", name: "IAMS" }, to: "a@example.ge", subject: "გამარჯობა · Привет", text: "ტექსტი\n.точка", html: "<p>x</p>", lang: "ka" });
  const signed = dkimSign(msg, { domain: "iams.localhost", selector: "iams1", privateKey: k.privateKey });
  expect(dkimVerify(signed, k.publicB64)).toBe(true);
  expect(dkimVerify(signed.replace("a@example.ge", "b@example.ge"), k.publicB64)).toBe(false);
  expect(textOf(msg)).toBe("ტექსტი\r\n.точка");
  expect(encodeWords("ok")).toBe("ok");
  expect(dotStuff("a\r\n.b")).toBe("a\r\n..b\r\n.\r\n");
});

test("password policy: length, classes until enough entropy, personal parts", () => {
  expect(checkPassword("Abcdef1").problems).toContain("pw.length");
  expect(checkPassword("Mtatsminda-cable-car-1905").ok).toBe(true);
  // A long lowercase passphrase needs no digits or capitals.
  const phrase = "khachapuri with two eggs at the seaside";
  expect(entropy(phrase)).toBeGreaterThan(64);
  expect(checkPassword(phrase).ok).toBe(true);
  expect(checkPassword("Nino-Beridze-2026-x", undefined, { name: "Nino Beridze" }).problems).toContain("pw.personal");
  expect(checkPassword("aaaaaaaaaaaaaaaaaaaa").problems).toContain("pw.weak");
});
