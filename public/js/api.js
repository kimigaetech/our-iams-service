// One API for the pages. Product: the server. `demo`: the same core runs here over IndexedDB (js/local.js).
import { h, icon } from "./ui.js";

/** An organization lives under /o/<n>/: its API is /o/<n>/api/…; the platform's is /api/…. */
export const ORG = location.pathname.match(/^\/o\/(\d+)/)?.[1] ?? null;
export const BASE = ORG ? `/o/${ORG}` : "";
export const mode = { local: false, config: null };
let local = null;

export async function loadConfig() {
  mode.config = await fetch(`${BASE}/api/config`).then((r) => r.json()).catch(() => ({ demo: false, demoAccounts: [] }));
  if (mode.config.demo && localStorage.getItem("iams.demoUser")) {
    local = await import("./local.js");
    await local.open(mode.config);
    mode.local = true;
  }
  return mode.config;
}

export async function startDemo(accountId) {
  local ??= await import("./local.js");
  await local.open(mode.config);
  localStorage.setItem("iams.demoUser", accountId);
  mode.local = true;
}
export async function resetDemo() {
  local ??= await import("./local.js");
  await local.wipe();
}
export function leaveDemo() {
  localStorage.removeItem("iams.demoUser");
  mode.local = false;
}

export async function api(method, path, body, headers = {}) {
  if (mode.local && !["config", "rates"].includes(path)) return local.request(method, path, body);
  const opts = { method, headers: { ...headers } };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined && method !== "GET") { opts.body = JSON.stringify(body); opts.headers["Content-Type"] = "application/json"; }
  else if (method !== "GET") { opts.body = "{}"; opts.headers["Content-Type"] = "application/json"; }
  const r = await fetch(`${path === "rates" ? "" : BASE}/api/${path}`, opts);
  const data = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
  if (!r.ok) throw Object.assign(new Error(data?.error ?? "err.server"), { status: r.status, code: data?.error ?? "err.server", params: data?.params ?? {} });
  return data;
}
export const books = (method, path, body) => api(method, `books/${path}`, body);

/** Uploads an image; returns its id. */
export async function upload(file) {
  if (mode.local) return local.saveFile(file);
  const fd = new FormData();
  fd.append("file", file);
  return (await api("POST", "files", fd)).id;
}

/** An <img> of a stored photo (thumbnail by default), or a placeholder icon. */
export function photo(id, { full = false, cls = "", ic = "image" } = {}) {
  if (!id) return h("span", { class: cls }, icon(ic));
  const img = h("img", { class: cls, alt: "", loading: "lazy" });
  if (mode.local) local.fileUrl(id).then((u) => { if (u) img.src = u; });
  else img.src = `${BASE}/api/files/${id}${full ? "" : "?s=thumb"}`;
  return img;
}
export async function photoUrl(id) {
  return mode.local ? local.fileUrl(id) : `${BASE}/api/files/${id}`;
}
