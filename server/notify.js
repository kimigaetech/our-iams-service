// Notices outside the site: after a write of the books (and after the hourly sweep) every notice goes to the
// accounts it is meant for, by the channel each person chose: e-mail, Telegram, or none; kinds turned off
// are skipped.
import { noticeFor, noticeText } from "../shared/notices.js";
import { permsOf } from "../shared/model.js";
import { letter, botText } from "./mail/texts.js";

export function makeNotifier({ db, store, mail, telegram, appUrl, instanceName }) {
  return async function deliver(notices) {
    if (!notices?.length) return;
    const accounts = store.list("members").filter((m) => m.active !== false && !m.pending);
    for (const m of accounts) {
      const u = db.query("SELECT email, lang, disabled, email_verified_at, tg_id FROM users WHERE id = ?").get(m.id);
      if (!u || u.disabled) continue;
      const prefs = store.get("prefs", m.id) ?? {};
      if (prefs.mail?.on === false) continue;
      const via = prefs.mail?.via === "telegram" && u.tg_id && telegram.ready() ? "telegram" : u.email && u.email_verified_at ? "email" : null;
      if (!via) continue;
      const perms = permsOf(m);
      const inScope = (siteId) => !m.sites?.length || m.sites.includes(siteId);
      for (const n of notices) {
        if (!noticeFor(n, { userId: m.id, perms, inScope })) continue;
        if ((prefs.mail?.off ?? []).includes(n.kind)) continue;
        const [title, text] = noticeText(n, u.lang ?? "en");
        const link = n.link ? `${appUrl}/${n.link}` : `${appUrl}/#/`;
        if (via === "telegram") await telegram.send(u.tg_id, botText("notice", u.lang, { title, text, link }));
        else mail.enqueue(`notice:${n.kind}`, u.email, letter("notice", u.lang, { title: `${title} · ${instanceName()}`, text }, link));
      }
    }
  };
}
