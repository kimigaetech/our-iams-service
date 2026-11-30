// Exchange rates of the National Bank of Georgia: GEL per one unit of a currency. Cached for 6 hours;
// on failure the last known rates (or rough defaults) are returned, marked as stale.
const URL_NBG = "https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/?currencies=USD&currencies=EUR&currencies=RUB";
const FALLBACK = { GEL: 1, USD: 2.7, EUR: 3.1, RUB: 0.033 };
let cached = null;

export async function rates() {
  if (cached && Date.now() - cached.fetchedAt < 6 * 3600e3) return cached;
  try {
    const r = await fetch(URL_NBG, { signal: AbortSignal.timeout(5000) });
    const data = await r.json();
    const gel = { GEL: 1 };
    for (const c of data?.[0]?.currencies ?? []) gel[c.code] = c.rate / (c.quantity || 1);
    if (!gel.USD) throw new Error("no rates");
    cached = { gel, date: data[0].date, source: "nbg.gov.ge", fetchedAt: Date.now(), stale: false };
  } catch {
    cached = cached ? { ...cached, stale: true, fetchedAt: Date.now() - 5 * 3600e3 } : { gel: FALLBACK, date: null, source: "fallback", fetchedAt: Date.now() - 5 * 3600e3, stale: true };
  }
  return cached;
}
