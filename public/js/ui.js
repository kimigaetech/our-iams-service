// UI kit: elements, icons, formatting, dialogs, toasts, multilingual and money inputs.
import { t, lang, L } from "./i18n.js";
import { TONE } from "/shared/model.js";

export function h(tag, attrs, ...kids) {
  const el = tag === "svg" || attrs?.__svg ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false || k === "__svg") continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.setAttribute("class", v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "value" && "value" in el && tag !== "button") el.value = v;
    else if (k === "checked" || k === "selected" || k === "disabled" || k === "indeterminate") el[k] = !!v;
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false || k === true) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const frag = (...kids) => { const f = document.createDocumentFragment(); append(f, kids); return f; };
// replaceChildren() takes the same children as h(): nested arrays, and null / false for "nothing".
const replace = Element.prototype.replaceChildren;
Element.prototype.replaceChildren = function (...kids) {
  return replace.apply(this, kids.flat(Infinity).filter((k) => k != null && k !== false && k !== true));
};

// ---------- icons (24×24 strokes) ----------
const P = {
  home: "M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5M9.5 21v-6h5v6",
  box: "M21 8 12 3 3 8v8l9 5 9-5V8ZM3 8l9 5 9-5M12 13v8",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  layers: "m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  pin: "M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  map: "m9 4-6 2.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Zm0 0v13.5m6-11V20",
  users: "M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm10 9v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7",
  user: "M19 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-7A3.5 3.5 0 0 0 5 18.5V20M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
  card: "M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11ZM3 10h18M7 15h3",
  shield: "M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z",
  inbox: "M3 13h5l1.5 3h5L16 13h5M5.5 5h13L21 13v5.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V13l2.5-8Z",
  truck: "M3 6h11v10H3V6Zm11 4h4l3 3v3h-7v-6ZM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  check: "m5 12.5 4.5 4.5L19 7.5",
  play: "M7 4.5v15l12-7.5-12-7.5Z",
  pause: "M8 5v14M16 5v14",
  wrench: "M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8 7.2 20l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.3-.6-.6-2.3 2.5-2.7Z",
  tool: "M10 5h4M12 5v4m-6.5 2h13l-1 9h-11l-1-9ZM9 15h6",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  x: "M6 6l12 12M18 6 6 18",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm9 2-4-4",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6m0 3h.01",
  send: "M21 3 3 10.5l7 2.5m11-10-8 18-3-8m11-10-11 10",
  mail: "M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Zm0 .5 9 6 9-6",
  chat: "M4 5h16v11H9l-5 4V5Zm4 5h8m-8-3h6",
  chevronR: "m9 6 6 6-6 6",
  chevronD: "m6 9 6 6 6-6",
  chevronL: "m15 6-6 6 6 6",
  arrowR: "M5 12h14m-5-5 5 5-5 5",
  edit: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Zm9.5-13.5 4 4",
  print: "M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2M7 14h10v6H7v-6Z",
  download: "M12 4v11m-5-5 5 5 5-5M5 20h14",
  upload: "M12 20V9m-5 5 5-5 5 5M5 4h14",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 1.5v2M12 20.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1.5 12h2M20.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z",
  menu: "M4 6h16M4 12h16M4 18h16",
  logout: "M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15M10 16l-4-4 4-4M6 12h10",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Zm4 4h4",
  alert: "M12 9v4m0 3.5h.01M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4.5l3 2",
  shelf: "M4 3v18M20 3v18M4 8h16M4 14h16M4 20h16",
  snow: "M12 2v20M4.9 6l14.2 12M4.9 18 19.1 6M9 4l3 2 3-2M9 20l3-2 3 2",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6m-6 4h3",
  scan: "M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8m8 0h2.5A1.5 1.5 0 0 1 20 5.5V8m0 8v2.5a1.5 1.5 0 0 1-1.5 1.5H16m-8 0H5.5A1.5 1.5 0 0 1 4 18.5V16M8 8v8m3-8v8m3-8v8m3-8v8",
  scale: "M12 4v16M6 20h12M5 8h14M7.5 8 4 15a3.5 3.5 0 0 0 7 0L7.5 8Zm9 0L13 15a3.5 3.5 0 0 0 7 0l-3.5-7Z",
  monitor: "M3 5h18v11H3V5Zm6 15h6m-3-4v4",
  printer: "M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2M7 14h10v6H7v-6Z",
  wifi: "M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01",
  phone: "M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm4 15h2",
  camera: "M3 8.5A1.5 1.5 0 0 1 4.5 7H7l1.5-2.5h7L17 7h2.5A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-10ZM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7l1-8Z",
  wind: "M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7",
  chair: "M7 3h10v9H7V3Zm-2 9h14v3H5v-3Zm2 3v6m10-6v6",
  cart: "M3 4h2.5l2.2 11h10.6L20.5 7H7M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm9 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  store: "M4 9.5V20h16V9.5M3 4h18l-1.5 5.5a2.6 2.6 0 0 1-5 0 2.6 2.6 0 0 1-5 0 2.6 2.6 0 0 1-5 0L3 4Zm7 16v-5h4v5",
  warehouse: "M3 20V8.5L12 4l9 4.5V20M7 20v-8h10v8M7 15h10",
  office: "M5 21V4h10v17M15 9h4v12M8 8h2m-2 4h2m-2 4h2M3 21h18",
  service: "M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8 7.2 20l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.3-.6-.6-2.3 2.5-2.7Z",
  other: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  plan: "M3 3h18v18H3V3Zm0 7h7V3m4 18v-7h7",
  rotate: "M20 12a8 8 0 1 1-2.3-5.6M20 4v4.5h-4.5",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1",
  star: "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z",
  grid: "M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z",
  up: "m6 15 6-6 6 6",
  down: "m6 9 6 6 6-6",
  folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-12Z",
  tag: "M3 12V4h8l10 10-8 8L3 12Zm5-4h.01",
  key: "M15 9a3 3 0 1 0-6 0 3 3 0 0 0 6 0Zm-4.5 2.5L3 19v2h3v-2h2v-2h2l1.7-1.7",
  copy: "M8 8h12v12H8V8ZM4 16V4h12",
  qr: "M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h2v2h-2v-2Zm4 0h2v2h-2v-2Zm-4 4h2v2h-2v-2Zm4 0h2v2h-2v-2Z",
  undo: "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  image: "M4 5h16v14H4V5Zm0 11 4.5-4.5L13 16m-1-1.5 2.5-2.5L20 17M15.5 9.5h.01",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
};
export function icon(name, cls = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", `i ${cls}`.trim());
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", P[name] ?? P.other);
  s.append(p);
  return s;
}
export const ICONS = Object.keys(P);

// ---------- formatting ----------
const LOCALE = { ka: "ka-GE", en: "en-GB", ru: "ru-RU" };
export const locale = () => LOCALE[lang.ui] ?? "en-GB";
export function fmtDate(ms, withTime = false) {
  if (!ms) return "—";
  const d = new Date(ms);
  return d.toLocaleDateString(locale(), { day: "2-digit", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) });
}
export const fmtNum = (n) => new Intl.NumberFormat(locale()).format(n ?? 0);
export const isoDate = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : "");
export function ago(ms) {
  const s = (Date.now() - ms) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  if (Math.abs(s) < 60) return rtf.format(-Math.round(s), "second");
  if (Math.abs(s) < 3600) return rtf.format(-Math.round(s / 60), "minute");
  if (Math.abs(s) < 86400) return rtf.format(-Math.round(s / 3600), "hour");
  if (Math.abs(s) < 86400 * 30) return rtf.format(-Math.round(s / 86400), "day");
  return fmtDate(ms);
}

/** Money: minor units in `cur`, shown in the viewer's currency (lang.cur; "auto" = the currency of the books). */
export const rates = { gel: { GEL: 1 }, base: "GEL" };
export function moneyIn(minor, cur, to) {
  const g = rates.gel;
  if (cur === to || !g[cur] || !g[to]) return { minor, cur, conv: false };
  return { minor: Math.round((minor * g[cur]) / g[to]), cur: to, conv: true };
}
export function fmtMoney(minor, cur) {
  if (minor == null) return "—";
  const to = lang.cur === "auto" ? rates.base : lang.cur;
  const m = moneyIn(minor, cur, to);
  const whole = m.minor % 100 === 0;
  let s;
  try {
    s = new Intl.NumberFormat(locale(), { style: "currency", currency: m.cur, currencyDisplay: "narrowSymbol", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })
      .formatToParts(m.minor / 100).map((p) => (p.type === "currency" && m.cur === "GEL" ? "₾" : p.value)).join("");
  } catch { s = `${(m.minor / 100).toFixed(2)} ${m.cur}`; }
  return m.conv ? `≈ ${s}` : s;
}
export function moneyEl(v) {
  if (!v || v.minor == null) return h("span", { class: "faint" }, "—");
  const to = lang.cur === "auto" ? rates.base : lang.cur;
  const conv = v.cur !== to;
  return h("span", { class: "num", title: conv ? fmtMoneyRaw(v.minor, v.cur) : null }, fmtMoney(v.minor, v.cur));
}
const fmtMoneyRaw = (minor, cur) => `${(minor / 100).toLocaleString(locale(), { maximumFractionDigits: 2 })} ${cur === "GEL" ? "₾" : cur}`;

// ---------- small components ----------
export function badge(state) {
  return h("span", { class: `badge ${TONE[state] ?? ""}` }, h("span", { class: "dot" }), t(`state.${state}`));
}
const OP_TONE = { done: "good", in_transit: "accent", partial: "warn", pending: "warn", rejected: "mute", cancelled: "mute", open: "info" };
export const opBadge = (status) => h("span", { class: `badge ${OP_TONE[status] ?? ""}` }, h("span", { class: "dot" }), t(`opst.${status}`));
export const empty = (ic, title, text, ...actions) => h("div", { class: "empty" }, icon(ic), h("b", {}, title), text ? h("p", {}, text) : null, actions.length ? h("div", { class: "row" }, actions) : null);
export const field = (label, input, { req, hint, wide } = {}) => h("label", { class: `field${wide ? " wide" : ""}` }, h("span", {}, label, req ? h("span", { class: "req" }, " *") : null), input, hint ? h("span", { class: "hint" }, hint) : null);
export const fact = (k, v) => h("div", { class: "fact" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v ?? "—"));
export function select(name, options, value, attrs = {}) {
  return h("select", { name, ...attrs }, options.map(([v, label]) => h("option", { value: v, selected: String(v) === String(value ?? "") }, label)));
}
export const avatar = (name, cls = "") => h("span", { class: `ava ${cls}`, style: `--h:${[...(name ?? "?")].reduce((a, c) => a + c.charCodeAt(0), 0) % 360}` }, (name ?? "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase());

/** Multilingual input: one box with KA / EN / RU tabs; returns { el, value() }. */
export function l10nInput(value = {}, { placeholder, required, multiline } = {}) {
  const v = { ...(typeof value === "string" ? { ka: value } : value ?? {}) };
  let cur = v[lang.data === "auto" ? lang.ui : lang.data] != null || !Object.values(v).some(Boolean) ? (lang.data === "auto" ? lang.ui : lang.data) : Object.keys(v).find((k) => v[k]) ?? "ka";
  const ph = (l) => (typeof placeholder === "object" && placeholder ? placeholder[l] || L(placeholder, l) : placeholder ?? "");
  const input = h(multiline ? "textarea" : "input", { value: v[cur] ?? "", placeholder: ph(cur), required: required && !Object.values(v).some(Boolean) ? true : null });
  const tabs = h("div", { class: "l10n-tabs" });
  const draw = () => {
    tabs.replaceChildren(...["ka", "en", "ru"].map((l) => h("button", { type: "button", class: `${l === cur ? "on" : ""}${v[l] ? " has" : ""}`, title: t(`lang.${l}`), onclick: () => { cur = l; input.value = v[l] ?? ""; input.placeholder = ph(l); draw(); input.focus(); } }, l.toUpperCase())));
  };
  input.addEventListener("input", () => { v[cur] = input.value; if (required) input.required = !Object.values(v).some((x) => x?.trim()); draw(); });
  draw();
  return { el: h("div", { class: "l10n" }, input, tabs), value: () => Object.fromEntries(Object.entries(v).filter(([, x]) => x?.trim()).map(([k, x]) => [k, x.trim()])), input };
}

/** Money input: amount and currency; value() → { minor, cur } or null. */
export function moneyInput(v, defCur) {
  const amount = h("input", { type: "number", step: "0.01", min: "0", value: v?.minor != null ? v.minor / 100 : "", placeholder: "0.00", inputmode: "decimal" });
  const cur = select("cur", ["GEL", "USD", "EUR", "RUB"].map((c) => [c, c === "GEL" ? "₾ GEL" : c]), v?.cur ?? defCur);
  return { el: h("div", { class: "money-in" }, amount, cur), value: () => (amount.value === "" ? null : { minor: Math.round(Number(amount.value) * 100), cur: cur.value }) };
}

// ---------- toasts and dialogs ----------
export function toast(msg, bad = false) {
  const el = h("div", { class: `toast${bad ? " bad" : ""}` }, msg);
  document.getElementById("toasts").append(el);
  setTimeout(() => el.remove(), bad ? 6000 : 3200);
}
export function errText(e) {
  if (e?.code) return t(e.code, { ...e.params, state: e.params?.state ? t(`state.${e.params.state}`) : "", kind: e.params?.kind ? t(`op.${e.params.kind}`) : "", field: e.params?.field ? t(`pf.${e.params.field}`) : "" });
  return e?.message || t("err.server");
}

/** Opens a dialog built by `build(close)`; resolves with what close() gets. */
export function dialog(build, { wide } = {}) {
  return new Promise((resolve) => {
    const dlg = h("dialog", { class: `dlg${wide ? " wide" : ""}` });
    const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(null); });
    dlg.append(build(close));
    document.body.append(dlg);
    dlg.showModal();
    dlg.querySelector("input:not([type=hidden]),select,textarea")?.focus();
  });
}
export function confirmDialog(text, { ok, danger } = {}) {
  return dialog((close) => h("div", {}, h("p", {}, text), h("div", { class: "dlg-foot" },
    h("button", { class: "btn", type: "button", onclick: () => close(false) }, t("ui.cancel")),
    h("button", { class: `btn ${danger ? "danger" : "primary"}`, type: "button", onclick: () => close(true) }, ok ?? t("ui.ok")))));
}
/** A form in a dialog: `fields` are elements; `collect()` returns the value or throws a message. */
export function formDialog(title, body, collect, { ok, wide, danger } = {}) {
  return dialog((close) => {
    const err = h("div", { class: "note bad hidden" });
    return h("form", {
      onsubmit: async (e) => {
        e.preventDefault();
        try { const v = await collect(); if (v !== undefined) close(v); }
        catch (x) { err.textContent = errText(x); err.classList.remove("hidden"); }
      },
    }, h("h2", {}, title), body, err, h("div", { class: "dlg-foot" },
      h("button", { class: "btn", type: "button", onclick: () => close(null) }, t("ui.cancel")),
      h("button", { class: `btn ${danger ? "danger" : "primary"}`, type: "submit" }, ok ?? t("ui.save"))));
  }, { wide });
}
