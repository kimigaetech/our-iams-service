// Signed-out pages: the sign-in page of the instance (the first start, sign-up, a forgotten password,
// invitations); help and support need no account. On a demo server the sign-in page shows what the product
// does and the demo accounts, one click each.
import { h, icon, avatar } from "../ui.js";
import { signinCard, signupCard, forgotCard, resetCard, inviteCard, firstRunCard } from "./account.js";
import { t, L } from "../i18n.js";
import { startDemo } from "../api.js";
import { S } from "../state.js";
import { lookSwitcher, langPopover } from "../app.js";
import { BRAND } from "/shared/brand.js";
import { DEFAULT_TEMPLATES } from "/shared/model.js";

/** What the product does, grouped as a chain meets it. */
const FEATS = [
  ["box", "feat.books"], ["truck", "feat.transfer"], ["camera", "feat.protocol"], ["qr", "feat.labels"],
  ["wrench", "feat.requests"], ["tool", "feat.maintenance"], ["receipt", "feat.accounting"], ["grid", "feat.reports"],
  ["key", "feat.it"], ["plan", "feat.plan"], ["shield", "feat.access"], ["globe", "feat.langs"],
];

function top() {
  return h("header", { class: "landing-top" },
    h("a", { class: "brand", href: "#/" }, h("span", { class: "brand-mark" }, BRAND.mark), h("span", { class: "brand-name" }, h("b", {}, BRAND.name), h("span", {}, S.cfg?.name && S.cfg.name !== BRAND.name ? S.cfg.name : t("land.eyebrow")))),
    h("nav", { class: "land-nav hide-m" }, h("a", { href: "#/help" }, t("help.title")), h("a", { href: "#/support" }, t("nav.support"))),
    h("div", { style: "flex:1" }), langPopover(), lookSwitcher());
}
function foot() {
  return h("footer", { class: "foot" },
    h("span", {}, `© ${new Date().getFullYear()} ${S.cfg?.name || BRAND.name}`),
    h("a", { href: "#/help" }, t("help.title")), h("a", { href: "#/support" }, t("nav.support")),
    BRAND.poweredBy ? h("a", { href: BRAND.poweredBy.url, target: "_blank", rel: "noopener" }, BRAND.poweredBy.label) : null);
}

export async function publicPage(route) {
  const cfg = S.cfg ?? {};
  // Help and support need no account.
  if (/^\/(help|support)/.test(route.path)) {
    const m = route.path.match(/^\/(help|support)(?:\/(\w+))?$/);
    const page = m?.[1] === "support" ? await (await import("./support.js")).support({ ...route, params: [m?.[2]] }) : await (await import("./docs.js")).help({ ...route, params: [m?.[2]] });
    return h("div", { class: "landing" }, top(), page, foot());
  }
  const view = ["/signup", "/forgot", "/reset", "/invite"].includes(route.path) ? route.path.slice(1) : "signin";
  if (cfg.demo && view === "signin") return demoPage(cfg);
  const card = cfg.auth?.first ? firstRunCard(cfg)
    : view === "signup" && cfg.auth?.signup ? signupCard(cfg) : view === "forgot" ? forgotCard() : view === "reset" ? resetCard(route.query) : view === "invite" ? await inviteCard(route.query) : signinCard(route.query);
  return h("div", { class: "landing" }, top(), h("section", { class: "auth-only" }, card), foot());
}

/** The demo server: what IAMS does and every account one click away. */
function demoPage(cfg) {
  return h("div", { class: "landing" }, top(),
    h("section", { class: "landing-hero" },
      h("div", { class: "stack" },
        h("span", { class: "badge accent", style: "align-self:flex-start" }, t("land.eyebrow")),
        h("h1", {}, t("land.title")),
        h("p", { class: "lead" }, t("land.lead")),
        h("ul", { class: "land-points" }, ["land.p1", "land.p2", "land.p3"].map((k) => h("li", {}, icon("check", "sm"), t(k))))),
      h("div", { class: "stack" }, demoCard(cfg))),
    h("section", { class: "landing-feats" }, FEATS.map(([ic, k]) => h("div", { class: "feat" }, h("div", { class: "ic" }, icon(ic)), h("b", {}, t(k)), h("p", {}, t(`${k}.d`))))),
    foot());
}

function demoCard(cfg) {
  const busy = { on: false };
  const tplName = (id) => L(DEFAULT_TEMPLATES.find((x) => x.id === id)?.name);
  return h("section", { class: "card auth-card stack" },
    h("div", {}, h("h2", {}, t("demo.title")), h("p", { class: "muted small", style: "margin-top:4px" }, t("demo.text"))),
    h("div", { class: "demo-list" }, cfg.demoAccounts.map((a) => h("button", {
      type: "button", class: "demo-row",
      onclick: async () => {
        if (busy.on) return;
        busy.on = true;
        await startDemo(a.id);
        location.hash = "#/";
        location.reload();
      },
    }, avatar(a.name), h("span", {}, h("b", {}, a.name), h("div", { class: "small muted" }, t(a.kind === "admin" ? "demo.admin.d" : `demo.${a.template}.d`))),
      h("span", { class: `badge ${a.kind === "admin" ? "accent" : "info"}` }, a.kind === "admin" ? t("kind.admin") : tplName(a.template))))),
    h("p", { class: "tiny faint" }, t("demo.local")));
}
