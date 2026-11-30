// An e-mail message as RFC 5322 text: headers, a text and an HTML part. Bodies are base64, so every line is short
// 7-bit ASCII whatever the language; header text outside ASCII goes as RFC 2047 encoded words. Lines end in CRLF.
import { randomBytes } from "node:crypto";

const CRLF = "\r\n";
const ascii = (s) => /^[\x20-\x7e]*$/.test(s);

/** A header value as encoded words where needed, each word short enough for a 78-column line. */
export function encodeWords(s) {
  if (ascii(s)) return s;
  const words = [];
  let chunk = "";
  // Whole characters only: an encoded word must not split a UTF-8 sequence.
  for (const ch of s) {
    if (Buffer.byteLength(chunk + ch) > 45) { words.push(chunk); chunk = ""; }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString("base64")}?=`).join(`${CRLF} `);
}

/** A display name and address: "Name" <a@b>, the name quoted or encoded. */
export function mailbox(address, name) {
  if (!name) return `<${address}>`;
  const n = ascii(name) ? `"${name.replace(/["\\]/g, "\\$&")}"` : encodeWords(name);
  return `${n} <${address}>`;
}

function base64Lines(s) {
  const b = Buffer.from(s.replace(/\r?\n/g, CRLF)).toString("base64");
  const out = [];
  for (let i = 0; i < b.length; i += 76) out.push(b.slice(i, i + 76));
  return out.join(CRLF);
}

/** RFC 5322 date: "Tue, 10 Nov 2026 14:03:00 +0000". */
export function rfcDate(d) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p = (n) => String(n).padStart(2, "0");
  return `${days[d.getUTCDay()]}, ${p(d.getUTCDate())} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`;
}

export const domainOf = (address) => address.slice(address.lastIndexOf("@") + 1).toLowerCase();

/** The whole message (headers, empty line, body), ready to be signed and sent. */
export function buildMessage(m) {
  const domain = m.idDomain ?? domainOf(m.from.address);
  const boundary = `=_iams_${randomBytes(12).toString("hex")}`;
  const headers = [
    ["From", mailbox(m.from.address, m.from.name)],
    ["To", `<${m.to}>`],
    ["Subject", encodeWords(m.subject)],
    ["Date", rfcDate(m.date ?? new Date())],
    ["Message-ID", `<${randomBytes(16).toString("hex")}@${domain}>`],
    ["MIME-Version", "1.0"],
    ["Content-Type", `multipart/alternative; boundary="${boundary}"`],
    ...(m.lang ? [["Content-Language", m.lang]] : []),
    ["Auto-Submitted", "auto-generated"],
    ...Object.entries(m.headers ?? {}),
  ];
  const part = (type, body) =>
    `--${boundary}${CRLF}Content-Type: ${type}; charset=utf-8${CRLF}Content-Transfer-Encoding: base64${CRLF}${CRLF}${base64Lines(body)}${CRLF}`;
  return headers.map(([k, v]) => `${k}: ${v}`).join(CRLF) + CRLF + CRLF
    + part("text/plain", m.text) + part("text/html", m.html) + `--${boundary}--${CRLF}`;
}

/** Decoded text part of a message built here (the admin's mail log shows it in "log" mode). */
export function textOf(message) {
  const m = message.match(/Content-Type: text\/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/);
  return m ? Buffer.from(m[1].replace(/\r\n/g, ""), "base64").toString("utf8") : "";
}
