// DNS lookups the mail code needs (MX, A, TXT, PTR): the system resolver for delivery, Google DNS over HTTPS for
// the admin's record check (it is what most receivers see, and a changed record shows up there within minutes).
import { promises as dns } from "node:dns";

/** "Not found" answers read as empty; other failures (timeouts, SERVFAIL) are thrown: the caller retries later. */
const EMPTY = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN", "ENONAME", "DNS_ENOTFOUND", "DNS_ENODATA"]);
async function orEmpty(p) {
  try { return await p; } catch (e) { if (EMPTY.has(e?.code ?? "")) return []; throw e; }
}
const clean = (h) => h.toLowerCase().replace(/\.$/, "");

export const systemResolver = {
  async mx(domain) {
    const rows = await orEmpty(dns.resolveMx(domain));
    // A "null MX" (RFC 7505: preference 0, exchange ".") means the domain takes no mail.
    return rows.filter((r) => clean(r.exchange) !== "").sort((x, y) => x.priority - y.priority).map((r) => clean(r.exchange));
  },
  a: (host) => orEmpty(dns.resolve4(host)),
  async txt(name) { return (await orEmpty(dns.resolveTxt(name))).map((parts) => parts.join("")); },
  async ptr(ip) { return (await orEmpty(dns.reverse(ip))).map(clean); },
};

/** One TXT answer as the strings it is made of, joined: `"a" "b"` (quoted form) or plain text. */
export function txtData(data) {
  const s = data.trim();
  if (!s.startsWith('"')) return s;
  return [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, "$1")).join("");
}

const TYPES = { A: 1, PTR: 12, MX: 15, TXT: 16 };
export function dohResolver(fetchFn = (u, i) => fetch(u, i), base = "https://dns.google/resolve") {
  const ask = async (name, type) => {
    const res = await fetchFn(`${base}?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw Object.assign(new Error(`DoH ${res.status}`), { code: `DOH_${res.status}` });
    const j = await res.json();
    if (j.Status === 3) return [];
    if (j.Status !== 0) throw Object.assign(new Error(`DNS status ${j.Status}`), { code: `DNS_${j.Status}` });
    return (j.Answer ?? []).filter((a) => a.type === TYPES[type]).map((a) => a.data);
  };
  return {
    async mx(domain) {
      return (await ask(domain, "MX")).map((d) => d.trim().split(/\s+/)).filter((p) => p.length === 2 && clean(p[1]) !== "")
        .sort((x, y) => Number(x[0]) - Number(y[0])).map((p) => clean(p[1]));
    },
    a: (host) => ask(host, "A"),
    async txt(name) { return (await ask(name, "TXT")).map(txtData); },
    async ptr(ip) { return (await ask(ip.split(".").reverse().join(".") + ".in-addr.arpa", "PTR")).map(clean); },
  };
}
