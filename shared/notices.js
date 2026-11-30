// Notifications: what happened, to whom, in three languages. The core writes a notice; the bell shows it to
// the accounts it is meant for; the server also sends it by e-mail or Telegram to those who want it.
//
// notice: { id, at, kind, params, link, aud: { perm?, site?, user?, except? }, sev: info | warn | bad }

export const NOTICE_KINDS = {
  transfer_incoming: { sev: "info", t: {
    en: ["Shipment {no} is on its way to {to}", "{n} units from {from}. Accept them when they arrive."],
    ru: ["Отправка {no} едет на {to}", "{n} ед. с {from}. Примите их, когда они прибудут."],
    ka: ["გზავნილი {no} მიემართება {to}-ში", "{n} ერთეული {from}-დან. მიიღეთ, როცა ჩამოვა."] } },
  transfer_missing: { sev: "bad", t: {
    en: ["Shipment {no}: {n} units did not arrive", "They are now marked as missing."],
    ru: ["Отправка {no}: не прибыло {n} ед.", "Теперь они числятся как «Не найдено»."],
    ka: ["გზავნილი {no}: არ ჩამოვიდა {n} ერთეული", "ახლა ისინი აღრიცხულია როგორც «არ მოიძებნა»."] } },
  dispose_pending: { sev: "warn", t: {
    en: ["Disposal {no} waits for a decision", "{n} units, reason: {reason}."],
    ru: ["Ликвидация {no} ждёт решения", "{n} ед., причина: {reason}."],
    ka: ["ჩამოწერა {no} ელოდება გადაწყვეტილებას", "{n} ერთეული, მიზეზი: {reason}."] } },
  dispose_decided: { sev: "info", t: {
    en: ["Disposal {no}: {decision}", "Decided by {by}."],
    ru: ["Ликвидация {no}: {decision}", "Решение принял(а) {by}."],
    ka: ["ჩამოწერა {no}: {decision}", "გადაწყვიტა {by}-მ."] } },
  audit_missing: { sev: "bad", t: {
    en: ["Audit {no} at {site}: {n} units not found", "They are marked as missing."],
    ru: ["Инвентаризация {no} на {site}: не найдено {n} ед.", "Они отмечены как «Не найдено»."],
    ka: ["ინვენტარიზაცია {no} {site}-ში: ვერ მოიძებნა {n} ერთეული", "ისინი მონიშნულია როგორც «არ მოიძებნა»."] } },
  service_due: { sev: "warn", t: {
    en: ["Maintenance overdue at {site}", "{n} units are past their maintenance date."],
    ru: ["Просрочено ТО на {site}", "У {n} ед. прошёл срок обслуживания."],
    ka: ["ვადაგადაცილებული მომსახურება {site}-ში", "{n} ერთეულს გაუვიდა მომსახურების ვადა."] } },
  warranty_ending: { sev: "info", t: {
    en: ["Warranty ends soon at {site}", "{n} units: the warranty ends within {days} days."],
    ru: ["Скоро кончается гарантия на {site}", "{n} ед.: гарантия закончится в течение {days} дн."],
    ka: ["გარანტია მალე სრულდება {site}-ში", "{n} ერთეული: გარანტია დასრულდება {days} დღეში."] } },
  request_new: { sev: "warn", t: {
    en: ["Request {no}: {title}", "{site} · priority: {priority}."],
    ru: ["Заявка {no}: {title}", "{site} · приоритет: {priority}."],
    ka: ["განაცხადი {no}: {title}", "{site} · პრიორიტეტი: {priority}."] } },
  request_assigned: { sev: "info", t: {
    en: ["Request {no} is yours", "{title} · due {due}."],
    ru: ["Заявка {no} назначена вам", "{title} · срок {due}."],
    ka: ["განაცხადი {no} თქვენზეა", "{title} · ვადა {due}."] } },
  request_status: { sev: "info", t: {
    en: ["Request {no}: {status}", "{title}"],
    ru: ["Заявка {no}: {status}", "{title}"],
    ka: ["განაცხადი {no}: {status}", "{title}"] } },
  request_overdue: { sev: "bad", t: {
    en: ["Request {no} is overdue", "{title} · was due {due}."],
    ru: ["Заявка {no} просрочена", "{title} · срок был {due}."],
    ka: ["განაცხადი {no} ვადაგადაცილებულია", "{title} · ვადა იყო {due}."] } },
  asset_expiring: { sev: "warn", t: {
    en: ["{name} expires in {days} days", "{kind} · until {until}."],
    ru: ["{name}: истекает через {days} дн.", "{kind} · до {until}."],
    ka: ["{name} იწურება {days} დღეში", "{kind} · {until}-მდე."] } },
  signup_pending: { sev: "warn", t: {
    en: ["{name} signed up and waits for access", "Approve with the template {template} or choose the permissions."],
    ru: ["{name} зарегистрировался и ждёт доступа", "Одобрите по шаблону «{template}» или выберите права."],
    ka: ["{name} დარეგისტრირდა და წვდომას ელოდება", "დაამტკიცეთ შაბლონით «{template}» ან აირჩიეთ უფლებები."] } },
  support_new: { sev: "warn", t: {
    en: ["Support {no}: {name}", "{text}"],
    ru: ["Поддержка {no}: {name}", "{text}"],
    ka: ["მხარდაჭერა {no}: {name}", "{text}"] } },
  license_over: { sev: "bad", t: {
    en: ["{name}: more installations than seats", "{used} of {seats} seats are used."],
    ru: ["{name}: установок больше, чем мест", "Занято {used} из {seats} мест."],
    ka: ["{name}: ინსტალაციები ადგილებზე მეტია", "დაკავებულია {used} {seats}-დან."] } },
};

const fill = (s, p) => s.replace(/\{(\w+)\}/g, (_, k) => (p?.[k] ?? ""));

/** [title, text] of a notice in a language; params may themselves be { ka, en, ru } values. */
export function noticeText(n, lang = "en") {
  const def = NOTICE_KINDS[n.kind];
  if (!def) return [n.kind, ""];
  const l = def.t[lang] ? lang : "en";
  const p = {};
  for (const [k, v] of Object.entries(n.params ?? {})) p[k] = v && typeof v === "object" && !Array.isArray(v) ? (v[l] || v.ka || v.en || v.ru || "") : v;
  return def.t[l].map((s) => fill(s, p));
}

/** Is the notice meant for this account? */
export function noticeFor(n, { userId, perms, inScope }) {
  const a = n.aud ?? {};
  if (a.except && a.except === userId) return false;
  if (a.user && a.user !== userId) return false;
  if (a.perm && !perms.has(a.perm)) return false;
  if (a.site && !inScope(a.site)) return false;
  return true;
}

/** Words for request priorities and statuses inside notices (the interface has its own). */
export const PRIORITY_L = {
  urgent: { en: "urgent", ru: "срочно", ka: "სასწრაფო" }, high: { en: "high", ru: "высокий", ka: "მაღალი" },
  normal: { en: "normal", ru: "обычный", ka: "ჩვეულებრივი" }, low: { en: "low", ru: "низкий", ka: "დაბალი" },
};
export const STATUS_L = {
  new: { en: "new", ru: "новая", ka: "ახალი" }, assigned: { en: "assigned", ru: "назначена", ka: "მინიჭებულია" },
  in_progress: { en: "in progress", ru: "в работе", ka: "მუშავდება" }, waiting: { en: "waiting", ru: "ожидает", ka: "მოლოდინში" },
  done: { en: "done", ru: "выполнена", ka: "შესრულდა" }, cancelled: { en: "cancelled", ru: "отменена", ka: "გაუქმდა" },
};
export const ASSET_L = {
  license: { en: "license", ru: "лицензия", ka: "ლიცენზია" }, sim: { en: "SIM card", ru: "SIM-карта", ka: "SIM ბარათი" },
  domain: { en: "domain", ru: "домен", ka: "დომენი" }, cert: { en: "certificate", ru: "сертификат", ka: "სერტიფიკატი" },
  subscription: { en: "subscription", ru: "подписка", ka: "გამოწერა" },
};
