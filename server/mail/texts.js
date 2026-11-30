// Letters and Telegram messages in three languages: subject, lines of text and an optional button.
import { BRAND } from "../../shared/brand.js";

const T = {
  verify: {
    en: ["Confirm your e-mail", "Confirm that this address is yours: open the link below. It works for {hours} hours.", "Confirm e-mail"],
    ru: ["Подтвердите e-mail", "Подтвердите, что это ваш адрес: откройте ссылку ниже. Она действует {hours} ч.", "Подтвердить e-mail"],
    ka: ["დაადასტურეთ ელფოსტა", "დაადასტურეთ, რომ ეს მისამართი თქვენია: გახსენით ბმული ქვემოთ. ის მოქმედებს {hours} საათი.", "ელფოსტის დადასტურება"],
  },
  reset: {
    en: ["A new password", "Someone (hopefully you) asked to set a new password. The link works for 1 hour. If it was not you, ignore this letter: the password stays as it is.", "Set a new password"],
    ru: ["Новый пароль", "Кто-то (надеемся, вы) попросил задать новый пароль. Ссылка действует 1 час. Если это были не вы, просто удалите письмо: пароль не изменится.", "Задать новый пароль"],
    ka: ["ახალი პაროლი", "ვიღაცამ (იმედია, თქვენ) მოითხოვა ახალი პაროლის დაყენება. ბმული მოქმედებს 1 საათი. თუ ეს თქვენ არ იყავით, უბრალოდ წაშალეთ წერილი: პაროლი არ შეიცვლება.", "ახალი პაროლის დაყენება"],
  },
  invite: {
    en: ["{by} invites you to {org}", "{by} made you an account for the equipment books of {org}. Your login: {login}. Open the link, choose a password and you are in. The link works for 7 days.", "Choose a password"],
    ru: ["{by} приглашает вас в {org}", "{by} завёл(а) вам учётную запись в учёте оборудования {org}. Ваш логин: {login}. Откройте ссылку, задайте пароль — и вы внутри. Ссылка действует 7 дней.", "Задать пароль"],
    ka: ["{by} გიწვევთ {org}-ში", "{by}-მ შეგიქმნათ ანგარიში {org}-ის აღჭურვილობის აღრიცხვაში. თქვენი ლოგინი: {login}. გახსენით ბმული, აირჩიეთ პაროლი და შედით. ბმული მოქმედებს 7 დღე.", "პაროლის არჩევა"],
  },
  approved: {
    en: ["Your access is ready", "An administrator approved your account ({login}). Sign in to start.", "Sign in"],
    ru: ["Доступ открыт", "Администратор одобрил вашу учётную запись ({login}). Войдите, чтобы начать.", "Войти"],
    ka: ["წვდომა მზადაა", "ადმინისტრატორმა დაამტკიცა თქვენი ანგარიში ({login}). შედით დასაწყებად.", "შესვლა"],
  },
  support: {
    en: ["Support {no}: an answer", "{author} answered:\n{text}\n\nReply on the site{mailto}.", "Open the conversation"],
    ru: ["Поддержка {no}: ответ", "{author} ответил(а):\n{text}\n\nОтветьте на сайте{mailto}.", "Открыть переписку"],
    ka: ["მხარდაჭერა {no}: პასუხი", "{author}-მ გიპასუხათ:\n{text}\n\nუპასუხეთ საიტზე{mailto}.", "მიმოწერის გახსნა"],
  },
  supportNew: {
    en: ["Support {no}: {name}", "{name} ({contact}) wrote:\n{text}", "Answer"],
    ru: ["Поддержка {no}: {name}", "{name} ({contact}) пишет:\n{text}", "Ответить"],
    ka: ["მხარდაჭერა {no}: {name}", "{name} ({contact}) წერს:\n{text}", "პასუხი"],
  },
  invoice: {
    en: ["Invoice {no} for {org}", "Invoice {no}: {amount} for {plan}, {from} – {to}. Due by {due}.", "Open and pay"],
    ru: ["Счёт {no} для {org}", "Счёт {no}: {amount} за {plan}, {from} – {to}. Оплатить до {due}.", "Открыть и оплатить"],
    ka: ["ინვოისი {no} — {org}", "ინვოისი {no}: {amount} — {plan}, {from} – {to}. გადახდის ვადა: {due}.", "გახსნა და გადახდა"],
  },
  paid: {
    en: ["Payment received: {no}", "Thank you: {amount} for {org} is paid. The plan runs until {to}.", "Open the invoice"],
    ru: ["Оплата получена: {no}", "Спасибо: {amount} за {org} оплачено. Тариф действует до {to}.", "Открыть счёт"],
    ka: ["გადახდა მიღებულია: {no}", "გმადლობთ: {amount} — {org} გადახდილია. ტარიფი მოქმედებს {to}-მდე.", "ინვოისის გახსნა"],
  },
  orgStatus: {
    en: ["{org}: {status}", "{text}", "Open the organization"],
    ru: ["{org}: {status}", "{text}", "Открыть организацию"],
    ka: ["{org}: {status}", "{text}", "ორგანიზაციის გახსნა"],
  },
  code: {
    en: ["Sign-in code {code}", "Your sign-in code: {code}. It works for 10 minutes. If you did not try to sign in, change your password.", ""],
    ru: ["Код входа {code}", "Ваш код входа: {code}. Он действует 10 минут. Если вы не пытались войти, смените пароль.", ""],
    ka: ["შესვლის კოდი {code}", "თქვენი შესვლის კოდი: {code}. ის მოქმედებს 10 წუთი. თუ შესვლას არ ცდილობდით, შეცვალეთ პაროლი.", ""],
  },
  notice: {
    en: ["{title}", "{text}", "Open"],
    ru: ["{title}", "{text}", "Открыть"],
    ka: ["{title}", "{text}", "გახსნა"],
  },
  test: {
    en: ["Test letter", "If you read this, the mail of {name} works.", ""],
    ru: ["Проверочное письмо", "Если вы это читаете, почта {name} работает.", ""],
    ka: ["სატესტო წერილი", "თუ ამას კითხულობთ, {name}-ის ფოსტა მუშაობს.", ""],
  },
};

const FOOT = {
  en: "This letter was sent by {name} automatically; replies are not read.",
  ru: "Письмо отправлено {name} автоматически; ответы не читаются.",
  ka: "წერილი ავტომატურად გამოგზავნა {name}-მა; პასუხები არ იკითხება.",
};


const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fill = (s, p) => s.replace(/\{(\w+)\}/g, (_, k) => p[k] ?? "");

/** { subject, text, html, lang } of a letter. */
export function letter(kind, lang, params = {}, link = "") {
  const l = ["en", "ru", "ka"].includes(lang) ? lang : "en";
  const [subj, body, button] = (T[kind] ?? T.notice)[l];
  const p = { name: BRAND.name, ...params };
  const subject = `${fill(subj, p)} · ${BRAND.name}`;
  const lines = fill(body, p).split("\n");
  const foot = fill(FOOT[l], { name: params.org || BRAND.name });
  const text = [...lines, link ? `\n${link}` : "", "", "—", foot].join("\n");
  const html = `<!doctype html><html lang="${l}"><body style="margin:0;background:#f4f3f0;font-family:Segoe UI,Arial,sans-serif;color:#1c1c1a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #e3e0da;border-radius:10px" cellpadding="0" cellspacing="0">
<tr><td style="padding:20px 24px 4px;font-weight:700;font-size:15px;color:#1f5546">${esc(BRAND.name)}</td></tr>
<tr><td style="padding:8px 24px 4px;font-size:18px;font-weight:600">${esc(fill(subj, p))}</td></tr>
<tr><td style="padding:4px 24px 16px;font-size:14px;line-height:1.55">${lines.map((x) => `<p style="margin:8px 0">${esc(x)}</p>`).join("")}</td></tr>
${link && button ? `<tr><td style="padding:0 24px 20px"><a href="${esc(link)}" style="display:inline-block;background:#1f5546;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px">${esc(button)}</a>
<p style="font-size:12px;color:#77746d;margin:12px 0 0;word-break:break-all">${esc(link)}</p></td></tr>` : ""}
</table><p style="font-size:12px;color:#8b887f;max-width:520px">${esc(foot)}</p></td></tr></table></body></html>`;
  return { subject, text, html, lang: l };
}

/** Messages of the Telegram bot: plain text. */
const BOT = {
  code: { en: "{code} — your sign-in code for {host}. It works for 10 minutes.", ru: "{code} — ваш код входа на {host}. Действует 10 минут.", ka: "{code} — თქვენი შესვლის კოდი {host}-ისთვის. მოქმედებს 10 წუთი." },
  reset: {
    en: "A new password was asked for your account. Open the link within an hour:\n{link}\nIf it was not you, do nothing.",
    ru: "Для вашей учётной записи запросили новый пароль. Откройте ссылку в течение часа:\n{link}\nЕсли это были не вы, ничего не делайте.",
    ka: "თქვენი ანგარიშისთვის ახალი პაროლი მოითხოვეს. გახსენით ბმული ერთ საათში:\n{link}\nთუ ეს თქვენ არ იყავით, არაფერი გააკეთოთ.",
  },
  linked: { en: "✓ Telegram is linked to {login} on {host}. Codes and notices will come here.", ru: "✓ Telegram привязан к {login} на {host}. Коды и уведомления будут приходить сюда.", ka: "✓ Telegram მიბმულია {login}-ზე {host}-ში. კოდები და შეტყობინებები აქ მოვა." },
  linkExpired: { en: "This link has expired. Open the profile on the site and link Telegram again.", ru: "Ссылка устарела. Откройте профиль на сайте и привяжите Telegram снова.", ka: "ბმულს ვადა გაუვიდა. გახსენით პროფილი საიტზე და ხელახლა მიაბით Telegram." },
  tgTaken: { en: "This Telegram is already linked to {login}. Unlink it there first.", ru: "Этот Telegram уже привязан к {login}. Сначала отвяжите его там.", ka: "ეს Telegram უკვე მიბმულია {login}-ზე. ჯერ იქ მოხსენით." },
  notice: { en: "{title}\n{text}\n{link}", ru: "{title}\n{text}\n{link}", ka: "{title}\n{text}\n{link}" },
  approved: { en: "✓ Your access to {host} is ready. Sign in: {link}", ru: "✓ Доступ к {host} открыт. Войдите: {link}", ka: "✓ წვდომა {host}-ზე მზადაა. შედით: {link}" },
  supportReply: { en: "Support {no} · {author}:\n{text}\n\n{link}", ru: "Поддержка {no} · {author}:\n{text}\n\n{link}", ka: "მხარდაჭერა {no} · {author}:\n{text}\n\n{link}" },
  supportNew: {
    en: "🆘 {no} · {name} ({contact})\n{text}\n\nReply to this message to answer.",
    ru: "🆘 {no} · {name} ({contact})\n{text}\n\nОтветьте на это сообщение, чтобы ответить человеку.",
    ka: "🆘 {no} · {name} ({contact})\n{text}\n\nუპასუხეთ ამ შეტყობინებას, რომ ადამიანს უპასუხოთ.",
  },
};
export function botText(kind, lang, params = {}) {
  const l = ["en", "ru", "ka"].includes(lang) ? lang : "en";
  return fill((BOT[kind] ?? BOT.notice)[l], { name: BRAND.name, ...params }).trim();
}
