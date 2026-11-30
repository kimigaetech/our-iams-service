// DKIM (RFC 6376): RSA-SHA256, relaxed/relaxed. dkimSign() adds the DKIM-Signature header on top of a message;
// dkimVerify() checks one against a public key (tests, and the admin's self-check before mail goes out).
import { createHash, createPrivateKey, createPublicKey, createSign, createVerify, generateKeyPairSync } from "node:crypto";

const CRLF = "\r\n";
/** The headers signed when present; From is required by the RFC. */
const SIGNED = ["from", "to", "subject", "date", "message-id", "mime-version", "content-type", "content-language", "auto-submitted"];

/** A new 2048-bit key: the private PEM, and the base64 of the public key for the "p=" tag of the DNS record. */
export function newDkimKey() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicB64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
  };
}

/** The TXT value of <selector>._domainkey.<domain>. */
export const dkimRecord = (publicB64) => `v=DKIM1; k=rsa; p=${publicB64}`;

function split(message) {
  const at = message.indexOf(CRLF + CRLF);
  const head = at === -1 ? message : message.slice(0, at);
  const body = at === -1 ? "" : message.slice(at + 4);
  // Folded lines (starting with a space or tab) belong to the header above.
  const headers = [];
  for (const line of head.split(CRLF)) {
    if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1] += CRLF + line;
    else headers.push(line);
  }
  return { headers, body };
}

/** Relaxed header canonicalization: lowercase name, unfolded value, runs of space as one, no space at the ends. */
export function relaxedHeader(h) {
  const colon = h.indexOf(":");
  const name = h.slice(0, colon).trim().toLowerCase();
  const value = h.slice(colon + 1).replace(/\r\n(?=[ \t])/g, "").replace(/[ \t]+/g, " ").trim();
  return `${name}:${value}`;
}

/** Relaxed body canonicalization: no trailing space on lines, runs of space as one, no empty lines at the end. */
export function relaxedBody(body) {
  const lines = body.split(CRLF).map((l) => l.replace(/[ \t]+/g, " ").replace(/ $/, ""));
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.length ? lines.join(CRLF) + CRLF : "";
}

const bodyHash = (body) => createHash("sha256").update(relaxedBody(body)).digest("base64");
const nameOf = (h) => h.slice(0, h.indexOf(":")).trim().toLowerCase();

/** Headers to sign, bottom-up for repeated names (RFC 6376 5.4.2). */
function pick(headers, names) {
  const used = new Map();
  const out = [];
  for (const n of names) {
    const all = headers.filter((h) => nameOf(h) === n);
    const k = used.get(n) ?? 0;
    const h = all[all.length - 1 - k];
    used.set(n, k + 1);
    out.push(h ?? `${n}:`);
  }
  return out;
}

/** The message with a DKIM-Signature header in front. */
export function dkimSign(message, key, now = Date.now()) {
  const { headers, body } = split(message);
  const present = SIGNED.filter((n) => headers.some((h) => nameOf(h) === n));
  const tags = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${key.domain}; s=${key.selector}; t=${Math.floor(now / 1000)}; h=${present.join(":")}; bh=${bodyHash(body)}; b=`;
  const signedText = pick(headers, present).map((h) => relaxedHeader(h) + CRLF).join("") + relaxedHeader(`DKIM-Signature: ${tags}`);
  const b = createSign("RSA-SHA256").update(signedText).sign(createPrivateKey(key.privateKey), "base64");
  // Folded every 72 characters of the signature so no line runs past the limit.
  const folded = (b.match(/.{1,72}/g) ?? []).join(`${CRLF}\t`);
  return `DKIM-Signature: ${tags}${folded}${CRLF}${message}`;
}

/** Checks the first DKIM-Signature of a message against a base64 public key. */
export function dkimVerify(message, publicB64) {
  const { headers, body } = split(message);
  const sigAt = headers.findIndex((h) => /^dkim-signature:/i.test(h));
  if (sigAt === -1) return false;
  const sig = headers[sigAt];
  const tags = new Map();
  for (const part of sig.slice(sig.indexOf(":") + 1).replace(/\s+/g, "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) tags.set(part.slice(0, eq), part.slice(eq + 1));
  }
  if (tags.get("a") !== "rsa-sha256" || tags.get("c") !== "relaxed/relaxed") return false;
  if (tags.get("bh") !== bodyHash(body)) return false;
  const rest = headers.filter((_, i) => i !== sigAt);
  const names = (tags.get("h") ?? "").toLowerCase().split(":").filter(Boolean);
  // The b= tag (only it, not bh=) is emptied; a tag starts after ":" or ";" and optional space.
  const emptied = relaxedHeader(sig).replace(/([:;] ?)b=[^;]*/, "$1b=");
  const text = pick(rest, names).map((h) => relaxedHeader(h) + CRLF).join("") + emptied;
  try {
    const pub = createPublicKey({ key: Buffer.from(publicB64, "base64"), format: "der", type: "spki" });
    return createVerify("RSA-SHA256").update(text).verify(pub, tags.get("b") ?? "", "base64");
  } catch {
    return false;
  }
}
