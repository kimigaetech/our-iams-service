// Marks of an audit taken without network: kept in the browser, sent in order when the network is back.
import { books } from "./api.js";
import { toast } from "./ui.js";
import { t } from "./i18n.js";

const KEY = "iams.offline.marks";
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } };
const write = (q) => localStorage.setItem(KEY, JSON.stringify(q));

export const queued = (opId) => read().filter((x) => !opId || x.opId === opId);
export function enqueue(opId, body) { write([...read(), { opId, body, at: Date.now() }]); }
/** A failed fetch (no network), not an answer of the server. */
export const isOffline = (e) => !navigator.onLine || e instanceof TypeError || e?.code === "err.offline";

let flushing = false;
export async function flush() {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (;;) {
      const q = read();
      if (!q.length) break;
      try { await books("POST", `ops/${q[0].opId}/mark`, q[0].body); }
      catch (e) { if (isOffline(e)) break; } // an error of the server (unknown code) drops the mark
      write(read().slice(1));
      sent++;
    }
  } finally { flushing = false; }
  if (sent) toast(t("off.sent", { n: sent }));
  return sent;
}
addEventListener("online", () => { void flush(); });
