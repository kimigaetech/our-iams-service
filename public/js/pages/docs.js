// Help articles: Markdown files under /help/<lang>/, shown inside the app and on the sign-in page.
// {{name}} is filled with the product name.
import { h, icon, empty } from "../ui.js";
import { t, lang } from "../i18n.js";
import { BRAND } from "/shared/brand.js";

export const HELP = ["start", "units", "operations", "protocol", "labels", "import", "requests", "maintenance", "accounting", "people", "security", "api", "faq"];

const fill = (s) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => ({ name: BRAND.name })[k] ?? "");

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => `<a href="${/^(https?:|#|mailto:)/.test(href) ? href : "#"}"${href.startsWith("http") ? ' target="_blank" rel="noopener"' : ""}>${text}</a>`);
}
/** A small Markdown: headings, paragraphs, lists, tables, code blocks, quotes. Text is escaped first. */
export function markdown(src) {
  const out = [];
  const lines = src.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) { const code = []; while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i]); out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`); continue; }
    const hd = l.match(/^(#{1,4})\s+(.*)$/);
    if (hd) { const n = hd[1].length; out.push(`<h${n} id="${hd[2].toLowerCase().replace(/[^\p{L}\d]+/gu, "-")}">${inline(hd[2])}</h${n}>`); continue; }
    if (/^\s*[-*]\s+/.test(l)) { const items = []; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(/^\s*[-*]\s+/, ""))}</li>`); i--; out.push(`<ul>${items.join("")}</ul>`); continue; }
    if (/^\s*\d+\.\s+/.test(l)) { const items = []; while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(/^\s*\d+\.\s+/, ""))}</li>`); i--; out.push(`<ol>${items.join("")}</ol>`); continue; }
    if (/^\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      i--;
      const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const body = rows.filter((r) => !/^\|[\s:|-]+\|$/.test(r));
      out.push(`<table class="t small"><thead><tr>${cells(body[0]).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.slice(1).map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    if (/^>\s?/.test(l)) { out.push(`<blockquote>${inline(l.replace(/^>\s?/, ""))}</blockquote>`); continue; }
    if (!l.trim()) continue;
    const para = [l];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|```|\s*[-*]\s|\s*\d+\.\s|\||>)/.test(lines[i + 1])) para.push(lines[++i]);
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

async function load(path) {
  const r = await fetch(path, { cache: "no-cache" });
  return r.ok ? r.text() : null;
}

/** #/help and #/help/<article>, in the interface language (English when there is no translation). */
export async function help(route) {
  const id = HELP.includes(route.params[0]) ? route.params[0] : null;
  const langs = [lang.ui, "en"];
  if (!id) {
    return h("div", { class: "page narrow docs" },
      h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("help.title")), h("p", { class: "sub" }, t("help.sub")))),
      h("div", { class: "help-grid" }, HELP.map((k) => h("a", { class: "card help-card", href: `#/help/${k}` }, h("b", {}, t(`help.${k}`)), h("span", { class: "small muted" }, t(`help.${k}.d`))))));
  }
  let text = null, shown = null;
  for (const l of langs) { text = await load(`/help/${l}/${id}.md`); if (text) { shown = l; break; } }
  if (!text) return h("div", { class: "page" }, empty("alert", t("ui.notFound"), ""));
  return h("div", { class: "page narrow docs" },
    h("div", { class: "crumbs" }, h("a", { href: "#/help" }, t("help.title")), h("span", { class: "sep" }, "›"), t(`help.${id}`)),
    shown !== lang.ui ? h("div", { class: "note info small" }, t("help.english")) : null,
    h("article", { class: "card prose", html: markdown(fill(text)) }),
    h("div", { class: "row", style: "justify-content:space-between" },
      HELP.indexOf(id) > 0 ? h("a", { class: "btn", href: `#/help/${HELP[HELP.indexOf(id) - 1]}` }, icon("chevronL", "sm"), t(`help.${HELP[HELP.indexOf(id) - 1]}`)) : h("span"),
      HELP.indexOf(id) < HELP.length - 1 ? h("a", { class: "btn", href: `#/help/${HELP[HELP.indexOf(id) + 1]}` }, t(`help.${HELP[HELP.indexOf(id) + 1]}`), icon("chevronR", "sm")) : null));
}
