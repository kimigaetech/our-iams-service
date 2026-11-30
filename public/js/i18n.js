// Languages: interface (ui), data (names of classes, models, sites…; "auto" follows the interface) and the
// currency amounts are shown in ("auto" = the currency of the books). The "common language" sets ui and data together.
import { DICT as D1 } from "./dict.js";
import { DICT2 } from "./dict2.js";
import { DICT3 } from "./dict3.js";
import { DICT4 } from "./dict4.js";
import { DICT5 } from "./dict5.js";
import { DICT6 } from "./dict6.js";
import { DICT7 } from "./dict7.js";

const DICT = { ...D1, ...DICT2, ...DICT3, ...DICT4, ...DICT5, ...DICT6, ...DICT7 };
import { L as pick } from "/shared/model.js";

const saved = (() => { try { return JSON.parse(localStorage.getItem("iams.lang")) || {}; } catch { return {}; } })();
const browser = (navigator.language || "ka").slice(0, 2);
export const lang = {
  ui: ["ka", "en", "ru"].includes(saved.ui) ? saved.ui : ["ka", "en", "ru"].includes(browser) ? browser : "ka",
  data: ["auto", "ka", "en", "ru"].includes(saved.data) ? saved.data : "auto",
  cur: ["auto", "GEL", "USD", "EUR", "RUB"].includes(saved.cur) ? saved.cur : "auto",
};
const IX = { en: 0, ru: 1, ka: 2 };

export function setLang(patch) {
  Object.assign(lang, patch);
  localStorage.setItem("iams.lang", JSON.stringify(lang));
  document.documentElement.lang = lang.ui;
}
export const dataLang = () => (lang.data === "auto" ? lang.ui : lang.data);

/** Interface text; {name} placeholders filled from params. Unknown keys show the key (easy to spot). */
export function t(key, params) {
  const row = DICT[key];
  let s = row ? row[IX[lang.ui]] ?? row[0] : key;
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? `{${k}}`));
  return s;
}
/** A multilingual value in the data language. */
export const L = (v, l) => pick(v, l ?? dataLang());
/** Plural-aware count: keys `<key>.one` / `<key>.few` / `<key>.many` (ru), `.one`/`.other` elsewhere. */
export function tn(key, n) {
  const cat = new Intl.PluralRules({ ka: "ka", en: "en", ru: "ru" }[lang.ui]).select(n);
  const k = DICT[`${key}.${cat}`] ? `${key}.${cat}` : DICT[`${key}.other`] ? `${key}.other` : `${key}.many`;
  return t(k, { n: new Intl.NumberFormat(lang.ui).format(n) });
}
