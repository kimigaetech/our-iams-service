// The Telegram bot with the Bot API replaced by a recorder: linking by /start, connecting the support chat by
// /bind, a reply in the support chat, messages it sends.
import { test, expect } from "bun:test";
import { makeTelegram } from "../server/telegram.js";

function setup() {
  const kv = new Map();
  const config = { get: (k, def) => ({ ...structuredClone(def), ...(kv.get(k) ?? {}) }), set: (k, v) => kv.set(k, structuredClone(v)) };
  const box = { seal: (x) => `sealed:${x}`, open: (x) => String(x).replace(/^sealed:/, "") };
  const calls = [];
  let mid = 100;
  const fetchFn = async (url, init) => {
    const method = url.split("/").pop();
    const body = JSON.parse(init.body);
    calls.push({ method, body });
    const result = method === "getMe" ? { username: "iams_test_bot" } : method === "sendMessage" ? { message_id: ++mid } : true;
    return new Response(JSON.stringify({ ok: true, result }));
  };
  const tg = makeTelegram({ config, box, appUrl: "https://iams.example.ge", fetchFn });
  return { tg, calls, config };
}
const msg = (text, chat = { id: 5, type: "private" }, extra = {}) => ({ update_id: 1, message: { message_id: 7, text, chat, from: { id: 42, first_name: "Nino", username: "nino_b" }, ...extra } });

test("saving the token asks Telegram who the bot is; links open the bot with a payload", async () => {
  const { tg, calls } = setup();
  await tg.save({ token: "123:ABC", on: true, mode: "webhook" });
  expect(tg.conf().username).toBe("iams_test_bot");
  expect(tg.conf().token).toBe("sealed:123:ABC");
  expect(calls.map((c) => c.method)).toEqual(["getMe", "setWebhook"]);
  expect(calls[1].body.url).toBe("https://iams.example.ge/api/telegram/webhook");
  expect(tg.link("tok_123-abc")).toBe("https://t.me/iams_test_bot?start=tok_123-abc");
  expect(tg.publicConf()).toEqual({ on: true, username: "iams_test_bot" });
});

test("/start with a payload links an account; other private messages get a hint", async () => {
  const { tg, calls } = setup();
  await tg.save({ token: "123:ABC", on: true, mode: "webhook" });
  const seen = [];
  tg.on.start = async (payload, from) => { seen.push([payload, from.id, from.username]); return "linked!"; };
  await tg.handle(msg("/start abcdefgh12345"));
  expect(seen).toEqual([["abcdefgh12345", "42", "nino_b"]]);
  expect(calls.at(-1)).toMatchObject({ method: "sendMessage", body: { chat_id: "5", text: "linked!" } });
  await tg.handle(msg("hello"));
  expect(calls.at(-1).body.text).toContain("iams.example.ge");
});

test("/bind with the code makes a group the support chat; a reply there goes to its conversation", async () => {
  const { tg, calls } = setup();
  await tg.save({ token: "123:ABC", on: true, mode: "webhook" });
  const group = { id: -900, type: "supergroup", title: "Support" };
  await tg.handle(msg("/bind 000000", group));
  expect(tg.conf().supportChat).toBe("");
  const code = tg.bindCode();
  await tg.handle(msg(`/bind@iams_test_bot ${code}`, group));
  expect([tg.conf().supportChat, tg.conf().supportTitle, tg.conf().bindCode]).toEqual(["-900", "Support", ""]);
  const replies = [];
  tg.on.reply = async (chat, to, from, text) => { replies.push([chat, to, from.name, text]); return true; };
  await tg.handle(msg("We sent you a link", group, { reply_to_message: { message_id: 101 } }));
  expect(replies).toEqual([["-900", 101, "Nino", "We sent you a link"]]);
  expect(calls.at(-1).method).toBe("setMessageReaction");
  // Messages in the group that answer nothing are ignored.
  const before = calls.length;
  await tg.handle(msg("just chatting", group));
  expect(calls.length).toBe(before);
});

test("the webhook checks its secret header; nothing is sent while the bot is off", async () => {
  const { tg, calls } = setup();
  await tg.save({ token: "123:ABC", on: true, mode: "webhook" });
  const bad = await tg.webhook(new Request("https://x/api/telegram/webhook", { method: "POST", body: "{}", headers: { "x-telegram-bot-api-secret-token": "nope" } }));
  expect(bad.status).toBe(403);
  const ok = await tg.webhook(new Request("https://x/api/telegram/webhook", { method: "POST", body: JSON.stringify(msg("hi")), headers: { "x-telegram-bot-api-secret-token": tg.conf().secret } }));
  expect(ok.status).toBe(200);
  await tg.save({ on: false });
  const n = calls.length;
  expect(await tg.send("5", "hello")).toBe(null);
  expect(calls.length).toBe(n);
});
