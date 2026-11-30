// Support: a conversation of a person with the administrators, open to everybody, signed in or not (a
// forgotten password, a locked account, a question). A guest keeps a token of the conversation in the
// browser. New messages go to the support chat in Telegram, to the administrators' bell and to the support
// address; answers go back by Telegram or e-mail when the person has them. A reply to the bot's post in the
// support chat lands in the conversation too.
//   config "support": { whatsapp: "+995…", email: "support@…" }  — how to continue outside the site
import { json, fail, body, ipOf, makeThrottle, newId } from "./http.js";
import { hashToken, randomToken } from "./secrets.js";
import { letter, botText } from "./mail/texts.js";

export const DEFAULT_SUPPORT = { whatsapp: "", email: "" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function makeSupport({ db, config, mail, telegram, appUrl, newNotice }) {
  const throttle = makeThrottle();
  const conf = () => config.get("support", DEFAULT_SUPPORT);
  const q = {
    thread: db.query("SELECT * FROM support_threads WHERE id = ?"),
    messages: db.query("SELECT id, side, author, text, via, at FROM support_messages WHERE thread_id = ? ORDER BY id"),
    add: db.query("INSERT INTO support_messages(thread_id, side, author, text, via, at) VALUES (?, ?, ?, ?, ?, ?)"),
    touch: db.query("UPDATE support_threads SET updated_at = ?, status = ? WHERE id = ?"),
  };
  const noOf = (t) => `S-${t.no}`;
  const clean = (s, max) => String(s ?? "").trim().slice(0, max);
  const publicThread = (t) => ({ id: t.id, no: noOf(t), name: t.name, contact: t.contact, email: t.email, status: t.status, createdAt: t.created_at, updatedAt: t.updated_at, userId: t.user_id });

  /** Can this request read and write the conversation: its author (session or guest token), or an administrator. */
  function access(t, { s, admin, guest }) {
    if (!t) return null;
    if (admin) return "staff";
    if (s && t.user_id && t.user_id === s.id) return "user";
    if (guest && t.guest && hashToken(guest) === t.guest) return "user";
    return null;
  }

  /** A message from the person: to Telegram, the bell, the support address. */
  async function toSupport(t, text) {
    const p = { no: noOf(t), name: t.name, contact: t.contact || t.email || "—", text: text.slice(0, 1500) };
    const chat = telegram.conf().supportChat;
    if (chat) {
      const mid = await telegram.send(chat, botText("supportNew", "en", p));
      if (mid) db.query("INSERT OR REPLACE INTO tg_posts(chat, message, thread_id) VALUES (?, ?, ?)").run(chat, mid, t.id);
    }
    newNotice("support_new", { no: p.no, name: t.name, text: text.slice(0, 140) }, { perm: "users" }, `#/support/${t.id}`);
    const to = conf().email;
    if (to) mail.enqueue("support", to, letter("supportNew", "en", p, `${appUrl}/#/support/${t.id}`));
  }
  /** An answer of the administrators: to the person's Telegram, else to the e-mail of the conversation. */
  async function toPerson(t, author, text) {
    const u = t.user_id ? db.query("SELECT tg_id, lang, email, email_verified_at FROM users WHERE id = ?").get(t.user_id) : null;
    const link = `${appUrl}/#/support/${t.id}`;
    const lang = u?.lang ?? "en";
    if (u?.tg_id && telegram.ready()) { await telegram.send(u.tg_id, botText("supportReply", lang, { no: noOf(t), author, text, link })); return; }
    const email = t.email || u?.email;
    if (email) {
      const se = conf().email;
      const mailto = se ? { en: `, or write to ${se} with ${noOf(t)} in the subject`, ru: ` или напишите на ${se}, указав ${noOf(t)} в теме`, ka: ` ან მოგვწერეთ ${se}-ზე, თემაში ${noOf(t)}-ის მითითებით` }[lang] ?? "" : "";
      mail.enqueue("support", email, letter("support", lang, { no: noOf(t), author, text, mailto }, link));
    }
  }

  function addMessage(t, side, author, text, via) {
    const at = Date.now();
    q.add.run(t.id, side, author, text, via, at);
    q.touch.run(at, side === "user" ? "open" : t.status === "closed" ? "open" : "answered", t.id);
  }

  telegram.on.reply = async (chat, messageId, from, text) => {
    const row = db.query("SELECT thread_id FROM tg_posts WHERE chat = ? AND message = ?").get(chat, messageId);
    const t = row && q.thread.get(row.thread_id);
    if (!t) return false;
    addMessage(t, "staff", from.name, clean(text, 4000), "telegram");
    await toPerson(t, from.name, clean(text, 4000));
    return true;
  };

  /** /api/support/… for everybody; `s` is the session if there is one, `admin` when it may answer. */
  async function routes(req, p, M, { s, admin, user }) {
    const guest = req.headers.get("x-support-token") || null;
    if (p === "support/conf" && M === "GET") {
      const c = conf();
      return json({ whatsapp: c.whatsapp, email: c.email, telegram: telegram.publicConf().on });
    }
    if (p === "support/threads" && M === "POST") {
      if (throttle(`support|${ipOf(req)}`, 6, 3600e3)) return fail(429, "err.tooMany");
      const b = await body(req);
      const text = clean(b.text, 4000);
      if (!text) return fail(400, "err.supportText");
      const name = clean(b.name || user?.name, 120) || "—";
      const email = clean(b.email || (s?.email_verified_at ? s.email : ""), 200).toLowerCase();
      if (email && !EMAIL_RE.test(email)) return fail(400, "err.email");
      const token = s ? null : randomToken(24);
      const no = (db.query("SELECT max(no) n FROM support_threads").get().n ?? 0) + 1;
      const id = newId();
      const contact = clean(b.contact, 120) || (s?.login ? `@${s.login}` : "");
      db.query("INSERT INTO support_threads(id, no, user_id, name, contact, email, guest, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, no, s?.id ?? null, name, contact, email || null, token ? hashToken(token) : null, Date.now(), Date.now());
      const t = q.thread.get(id);
      addMessage(t, "user", name, text, "site");
      await toSupport(t, text);
      return json({ ...publicThread(q.thread.get(id)), token });
    }
    if (p === "support/mine" && M === "GET") {
      const rows = s ? db.query("SELECT * FROM support_threads WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30").all(s.id) : [];
      return json({ items: rows.map(publicThread) });
    }
    const mt = p.match(/^support\/threads\/(\w+)(?:\/(messages|status))?$/);
    if (mt) {
      const t = q.thread.get(mt[1]);
      const side = access(t, { s, admin, guest });
      if (!side) return fail(404, "err.notFound");
      if (!mt[2] && M === "GET") {
        if (side === "staff") db.query("UPDATE support_threads SET seen_at = ? WHERE id = ?").run(Date.now(), t.id);
        const u = admin && t.user_id ? db.query("SELECT id, login, name, email, tg_name, disabled FROM users WHERE id = ?").get(t.user_id) : null;
        return json({ ...publicThread(t), messages: q.messages.all(t.id), account: u, side });
      }
      if (mt[2] === "messages" && M === "POST") {
        if (throttle(`supportmsg|${t.id}|${side}`, 30, 3600e3)) return fail(429, "err.tooMany");
        const b = await body(req);
        const text = clean(b.text, 4000);
        if (!text) return fail(400, "err.supportText");
        const author = side === "staff" ? user.name : t.name;
        addMessage(t, side, author, text, "site");
        if (side === "staff") await toPerson(t, author, text);
        else await toSupport(q.thread.get(t.id), text);
        return json({ ok: true });
      }
      if (mt[2] === "status" && M === "POST" && side === "staff") {
        const b = await body(req);
        db.query("UPDATE support_threads SET status = ? WHERE id = ?").run(b.status === "closed" ? "closed" : "open", t.id);
        return json({ ok: true });
      }
    }
    if (p === "support/inbox" && M === "GET") {
      if (!admin) return fail(403, "err.forbidden", { perm: "users" });
      const rows = db.query(`SELECT t.*, (SELECT text FROM support_messages m WHERE m.thread_id = t.id ORDER BY id DESC LIMIT 1) AS last,
        (SELECT side FROM support_messages m WHERE m.thread_id = t.id ORDER BY id DESC LIMIT 1) AS last_side FROM support_threads t ORDER BY t.updated_at DESC LIMIT 200`).all();
      return json({ items: rows.map((t) => ({ ...publicThread(t), last: t.last, waiting: t.last_side === "user" && t.status !== "closed", unseen: (t.seen_at ?? 0) < t.updated_at && t.last_side === "user" })) });
    }
    return null;
  }

  return { routes, conf, toPerson, threadOf: (id) => q.thread.get(id) };
}
