// The Telegram bot of the instance (Bot API over HTTPS, no library):
//   - links an account: the site gives a link t.me/<bot>?start=<token>, the bot answers /start <token>;
//   - sends sign-in and password reset codes and notices to linked accounts;
//   - posts new support messages to the support chat; a reply to such a post goes back to its conversation.
// Updates come by long polling (works behind NAT, nothing to open) or by a webhook with a secret header.
import { randomToken } from "./secrets.js";

export const DEFAULT_TELEGRAM = { on: false, token: "", username: "", mode: "polling", secret: "", supportChat: "", supportTitle: "", bindCode: "" };
const API = "https://api.telegram.org";

export function makeTelegram({ config, box, appUrl, demo, fetchFn = fetch }) {
  const conf = () => config.get("telegram", DEFAULT_TELEGRAM);
  const token = () => box.open(conf().token);
  /** What the rest of the server does with an update: set by main.js. */
  const on = { start: async () => null, reply: async () => false };

  async function call(method, params = {}, tk = token()) {
    if (!tk) throw Object.assign(new Error("telegram off"), { code: "err.telegramOff" });
    const r = await fetchFn(`${API}/bot${tk}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params),
      signal: AbortSignal.timeout(method === "getUpdates" ? 35000 : 15000),
    });
    const j = await r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
    if (!j.ok) throw Object.assign(new Error(j.description ?? "telegram"), { code: "err.telegram", params: { text: j.description ?? "" } });
    return j.result;
  }
  const ready = () => !demo && conf().on && !!conf().token;

  /** Sends a text; returns the message id, or null when the bot is off or the chat refuses. */
  async function send(chat, text, extra = {}) {
    if (!ready() || !chat) return null;
    try { return (await call("sendMessage", { chat_id: chat, text: String(text).slice(0, 4000), disable_web_page_preview: true, ...extra })).message_id; }
    catch (e) { console.error("telegram send", e.message); return null; }
  }

  /** Saves the token after asking Telegram who the bot is; switches polling / webhook. */
  async function save(patch) {
    const c = conf();
    if (patch.token && patch.token !== "••••••") {
      const me = await call("getMe", {}, String(patch.token).trim());
      c.token = box.seal(String(patch.token).trim());
      c.username = me.username;
    }
    if ("on" in patch) c.on = !!patch.on;
    if (patch.mode) c.mode = patch.mode === "webhook" ? "webhook" : "polling";
    if (patch.clearChat) { c.supportChat = ""; c.supportTitle = ""; }
    if (!c.secret) c.secret = randomToken(24);
    config.set("telegram", c);
    await restart();
    return c;
  }
  /** A one-time code the administrator sends as "/bind <code>" in the group that becomes the support chat. */
  function bindCode() {
    const c = conf();
    c.bindCode = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, "0");
    config.set("telegram", c);
    return c.bindCode;
  }

  async function handle(u) {
    const m = u.message ?? u.edited_message;
    if (!m?.text) return;
    const chat = String(m.chat.id);
    const text = m.text.trim();
    const from = { id: String(m.from?.id ?? ""), name: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || m.from?.username || "Telegram", username: m.from?.username ?? "" };
    const c = conf();
    const bind = text.match(/^\/bind(?:@\w+)?\s+(\d{6})$/);
    if (bind) {
      if (c.bindCode && bind[1] === c.bindCode) {
        c.supportChat = chat;
        c.supportTitle = m.chat.title ?? from.name;
        c.bindCode = "";
        config.set("telegram", c);
        await send(chat, "✓ This chat now receives support messages. Reply to a message to answer the person.");
      }
      return;
    }
    if (chat === c.supportChat && m.reply_to_message) {
      if (await on.reply(chat, m.reply_to_message.message_id, from, text)) await call("setMessageReaction", { chat_id: chat, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👍" }] }).catch(() => {});
      return;
    }
    if (m.chat.type !== "private") return;
    const start = text.match(/^\/start(?:\s+([\w-]{8,80}))?$/);
    const answer = start?.[1] ? await on.start(start[1], from, chat) : null;
    await send(chat, answer ?? `This bot sends sign-in codes and notices of ${new URL(appUrl).host}. Link it from your profile on the site.`);
  }

  // ---------- long polling ----------
  let offset = 0, loop = null, stopped = true;
  async function poll() {
    while (!stopped) {
      try {
        const ups = await call("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "edited_message"] });
        for (const u of ups) { offset = u.update_id + 1; await handle(u).catch((e) => console.error("telegram update", e)); }
      } catch (e) {
        if (!stopped) { console.error("telegram poll", e.message); await new Promise((r) => setTimeout(r, 10000)); }
      }
    }
  }
  async function restart() {
    stopped = true;
    if (!ready()) return;
    const c = conf();
    if (c.mode === "webhook") {
      await call("setWebhook", { url: `${appUrl}/api/telegram/webhook`, secret_token: c.secret, allowed_updates: ["message", "edited_message"] }).catch((e) => console.error("telegram webhook", e.message));
      return;
    }
    await call("deleteWebhook").catch(() => {});
    stopped = false;
    loop = poll();
  }
  /** POST /api/telegram/webhook */
  async function webhook(req) {
    const c = conf();
    if (!ready() || c.mode !== "webhook" || req.headers.get("x-telegram-bot-api-secret-token") !== c.secret) return new Response("no", { status: 403 });
    await handle(await req.json().catch(() => ({}))).catch((e) => console.error("telegram update", e));
    return new Response("ok");
  }

  const link = (payload) => (conf().username ? `https://t.me/${conf().username}?start=${payload}` : null);
  return {
    conf, ready, send, save, bindCode, webhook, link, handle, on,
    start: () => restart(), stop: () => { stopped = true; void loop; },
    publicConf: () => ({ on: ready(), username: ready() ? conf().username : "" }),
  };
}
