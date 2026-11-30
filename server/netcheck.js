// Domains and TLS certificates of IT records with "check automatically": the certificate is read over TLS from
// port 443 of the host, the domain's expiry from RDAP. Only public addresses are contacted (no requests into
// the server's own network). Once a day per record; the hourly sweep turns the dates into notices.
import { connect } from "node:tls";
import { promises as dns } from "node:dns";

const PRIVATE4 = [[0, 8], [10, 8], [100.64, 10], [127, 8], [169.254, 16], [172.16, 12], [192.168, 16], [198.18, 15], [224, 4], [240, 4]];
function isPublic4(ip) {
  const n = ip.split(".").reduce((a, b) => a * 256 + Number(b), 0);
  return !PRIVATE4.some(([net, bits]) => {
    const base = String(net).split(".").concat(["0", "0", "0"]).slice(0, 4).reduce((a, b) => a * 256 + Number(b), 0);
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return ((n & mask) >>> 0) === ((base & mask) >>> 0);
  });
}
const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export async function publicAddress(host) {
  if (!HOST.test(host)) throw new Error("bad host name");
  const ips = await dns.resolve4(host);
  const ok = ips.find(isPublic4);
  if (!ok) throw new Error("the host is not on a public address");
  return ok;
}

/** { ok, until, issuer, names } of the certificate the host serves. */
export async function certOf(host, timeoutMs = 8000) {
  const ip = await publicAddress(host);
  return new Promise((resolve, reject) => {
    const sock = connect({ host: ip, port: 443, servername: host, rejectUnauthorized: false, timeout: timeoutMs }, () => {
      const c = sock.getPeerCertificate();
      sock.end();
      if (!c?.valid_to) return reject(new Error("no certificate"));
      resolve({
        ok: sock.authorized, until: Date.parse(c.valid_to), issuer: c.issuer?.O || c.issuer?.CN || "",
        names: String(c.subjectaltname ?? "").split(/,\s*/).map((x) => x.replace(/^DNS:/, "")).filter(Boolean),
        error: sock.authorized ? "" : String(sock.authorizationError ?? ""),
      });
    });
    sock.on("timeout", () => { sock.destroy(); reject(new Error("timeout")); });
    sock.on("error", reject);
  });
}

/** The registered domain of a host: the last two labels, three for second-level zones like com.ge. */
export function registered(host) {
  const p = host.split(".");
  const two = p.slice(-2).join(".");
  return /^(com|org|net|edu|gov|mil|pvt|school)\.[a-z]{2}$/.test(two) || /^co\.[a-z]{2}$/.test(two) ? p.slice(-3).join(".") : two;
}

/** { until, registrar } from RDAP; zones without RDAP (.ge) say so. */
export async function domainOf(host, fetchFn = fetch) {
  const d = registered(host);
  if (d.endsWith(".ge")) throw new Error("the .ge registry has no RDAP: enter the date by hand");
  const r = await fetchFn(`https://rdap.org/domain/${encodeURIComponent(d)}`, { headers: { Accept: "application/rdap+json" }, signal: AbortSignal.timeout(10000), redirect: "follow" });
  if (!r.ok) throw new Error(`RDAP ${r.status}`);
  const j = await r.json();
  const exp = (j.events ?? []).find((e) => e.eventAction === "expiration")?.eventDate;
  const registrar = (j.entities ?? []).find((e) => e.roles?.includes("registrar"))?.vcardArray?.[1]?.find((x) => x[0] === "fn")?.[3] ?? "";
  if (!exp) throw new Error("RDAP gave no expiry date");
  return { until: Date.parse(exp), issuer: registrar, ok: true, names: [d] };
}

/** Checks the IT records that are due; `save(id, result)` stores each result. */
export async function checkRecords(store, save, now = Date.now()) {
  for (const a of store.list("assets")) {
    if (!a.autoCheck || a.archived || !a.host) continue;
    if (a.checked?.at && now - a.checked.at < 20 * 3600e3) continue;
    let res;
    try { res = a.kind === "cert" ? await certOf(a.host) : await domainOf(a.host); }
    catch (e) { res = { ok: false, error: String(e.message ?? e).slice(0, 200), until: a.checked?.until ?? null }; }
    await save(a.id, res);
  }
}
