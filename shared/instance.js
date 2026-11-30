// The first start of an instance: settings and the chosen structure template. Used by the server when its
// books are empty and by `demo` in the browser.
import { DEFAULT_SETTINGS } from "./model.js";
import { presetClasses } from "./presets.js";
import { BRAND } from "./brand.js";

export async function initInstance(store, { preset = "retail", newId, now, currency = "GEL", name = "" }) {
  const settings = { ...structuredClone(DEFAULT_SETTINGS), id: "main", currency };
  settings.company = { ...settings.company, name: String(name).trim().slice(0, 120) };
  await store.put("settings", settings);
  for (const c of presetClasses(preset, newId)) await store.put("classes", { ...c, createdAt: now, updatedAt: now });
}

/** The record of an account in the books. */
export const memberDoc = ({ id, kind, login, email = null, name, perms = [], sites = [], template = null, pending = false, now }) =>
  ({ id, kind, login, email, name, perms: kind === "admin" ? [] : perms, sites, template, active: true, pending, employeeId: null, createdAt: now });

/**
 * Accounts of the `demo` command, one click away on the sign-in page: the administrator and staff with
 * the permission templates (signed in locally, data in IndexedDB).
 */
export const DEMO_NAME = "Demo Retail";
export const DEMO_ACCOUNTS = [
  { id: "demo-admin", kind: "admin", login: "nino", name: "Nino Beridze" },
  { id: "demo-manager", kind: "staff", template: "manager", login: "tamar", name: "Tamar Lomidze" },
  { id: "demo-storekeeper", kind: "staff", template: "storekeeper", login: "levan", name: "Levan Gelashvili" },
  { id: "demo-technician", kind: "staff", template: "technician", login: "davit", name: "Davit Abashidze" },
  { id: "demo-accountant", kind: "staff", template: "accountant", login: "ana", name: "Ana Tsiklauri" },
  { id: "demo-store", kind: "staff", template: "store", login: "mariam", name: "Mariam Kvaratskhelia" },
  { id: "demo-viewer", kind: "staff", template: "viewer", login: "salome", name: "Salome Dolidze" },
].map((a) => ({ ...a, email: `${a.login}@demo.${BRAND.domain}` }));
