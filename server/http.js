// Small HTTP helpers shared by the server modules.

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
});
export const fail = (status, code, params = {}) => json({ error: code, params }, status);
export const redirect = (to, headers = {}) => new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store", ...headers } });

export const cookieOf = (req, name) => (req.headers.get("cookie") ?? "").split(/;\s*/).map((p) => p.split("=")).find(([k]) => k === name)?.[1] ?? null;

export async function body(req) {
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) return {};
  try { const b = await req.json(); return b && typeof b === "object" ? b : {}; } catch { return {}; }
}

export const ipOf = (req, server) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || server?.requestIP?.(req)?.address || "local";
export const uaOf = (req) => (req.headers.get("user-agent") ?? "").slice(0, 200);

/** Sliding-window limit: true when `key` made more than `max` calls in `windowMs`. */
export function makeThrottle() {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some((t) => now - t < 3600e3)) hits.delete(k); }, 600e3).unref?.();
  return (key, max = 10, windowMs = 15 * 60e3) => {
    const now = Date.now();
    const a = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    a.push(now);
    hits.set(key, a);
    return a.length > max;
  };
}

export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);
