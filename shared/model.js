// Domain vocabulary of IAMS: unit states, operations, permissions, site kinds.
// The vocabulary is fixed: names are customizable only where meaning cannot drift (classes, fields, reasons).
// States and operations are fixed so a word always means one thing.

export const LANGS = ["ka", "en", "ru"];
export const CURRENCIES = ["GEL", "USD", "EUR", "RUB"];

/** Unit states. Every change of state is an operation in the journal. */
export const STATES = ["in_stock", "in_service", "in_transit", "under_repair", "missing", "pending_disposal", "disposed"];
/** States in which a unit is on the books and physically controlled. */
export const ACTIVE = ["in_stock", "in_service", "under_repair"];
export const TONE = {
  in_stock: "info", in_service: "good", in_transit: "accent", under_repair: "warn",
  missing: "bad", pending_disposal: "bad", disposed: "mute",
};

/**
 * Operations: kind → which states it starts from, the permission it needs.
 * `to` is the resulting state (null: no change of state, a function: decided by the request).
 */
export const OPS = {
  receive: { from: null, perm: "receive", icon: "inbox" },
  transfer: { from: ["in_stock", "in_service"], perm: "transfer", icon: "truck" },
  accept: { from: ["in_transit"], perm: "accept", icon: "check" },
  commission: { from: ["in_stock"], perm: "assign", icon: "play" },
  reserve: { from: ["in_service"], perm: "assign", icon: "pause" },
  assign: { from: ["in_stock", "in_service"], perm: "assign", icon: "user" },
  repair: { from: ["in_stock", "in_service"], perm: "repair", icon: "wrench" },
  repair_done: { from: ["under_repair"], perm: "repair", icon: "wrench" },
  service: { from: ["in_stock", "in_service"], perm: "service", icon: "tool" },
  dispose: { from: ["in_stock", "in_service", "under_repair", "missing"], perm: "dispose_request", icon: "trash" },
  audit: { from: null, perm: "audit", icon: "list" },
  // Kits: components are mounted on a host unit (a workplace = computer + monitor + scanner) and taken off again.
  assemble: { from: null, perm: "assign", icon: "layers" },
  disassemble: { from: null, perm: "assign", icon: "layers" },
};
/** Operations started from the "New operation" menu, in the order a business meets them. */
export const OP_MENU = ["receive", "transfer", "assign", "commission", "reserve", "repair", "repair_done", "service", "dispose", "audit"];

/** Operation document statuses. */
export const OP_STATUS = ["done", "in_transit", "partial", "pending", "rejected", "cancelled", "open"];

/**
 * Two kinds of accounts. An administrator sets the instance up and can do everything; what only an
 * administrator does (settings, accounts) is never given to staff. Staff have the permissions listed on
 * their account, limited to their sites when sites are set.
 */
export const KINDS = ["admin", "staff"];
/** What staff may be given: the operations, the reference data, reports and the change log. */
export const STAFF_PERMS = [
  "receive", "transfer", "accept", "assign", "repair", "service", "dispose_request", "dispose_approve", "audit",
  "catalog", "sites", "people", "export", "history", "request", "request_manage", "it",
];
/** Of administrators only: settings of the instance and accounts. */
export const ADMIN_PERMS = ["settings", "users"];
export const PERMS = [...STAFF_PERMS, ...ADMIN_PERMS];
/** Groups for the permission editor. */
export const PERM_GROUPS = {
  ops: ["receive", "transfer", "accept", "assign", "repair", "service", "dispose_request", "dispose_approve", "audit"],
  requests: ["request", "request_manage"],
  data: ["catalog", "sites", "people", "it"],
  reports: ["export", "history"],
};

/**
 * Templates of staff permissions: a starting point for a new account or a sign-up, edited per person
 * afterwards. The administrator edits the list in settings.
 */
export const DEFAULT_TEMPLATES = [
  { id: "manager", name: { en: "Manager", ru: "Руководитель", ka: "მენეჯერი" }, perms: STAFF_PERMS },
  { id: "storekeeper", name: { en: "Storekeeper", ru: "Кладовщик", ka: "მესაწყობე" }, perms: ["receive", "transfer", "accept", "assign", "repair", "dispose_request", "audit", "request"] },
  { id: "technician", name: { en: "Technician", ru: "Техник", ka: "ტექნიკოსი" }, perms: ["repair", "service", "dispose_request", "request", "request_manage"] },
  { id: "accountant", name: { en: "Accountant", ru: "Бухгалтер", ka: "ბუღალტერი" }, perms: ["dispose_approve", "export", "history"] },
  // Store staff: report what broke, follow the request; see the equipment of their site.
  { id: "store", name: { en: "Store staff", ru: "Сотрудник магазина", ka: "მაღაზიის თანამშრომელი" }, perms: ["request"] },
  { id: "viewer", name: { en: "Viewer", ru: "Наблюдатель", ka: "დამთვალიერებელი" }, perms: [] },
];

export const SITE_KINDS = ["store", "warehouse", "office", "service", "other"];
export const ROOM_KINDS = ["hall", "storage", "backroom", "office", "server", "checkout", "other"];
export const FIELD_TYPES = ["text", "number", "select", "date", "bool"];

/** Reasons offered by default; an administrator edits these lists in settings. */
export const DEFAULT_REASONS = {
  dispose: [
    { id: "worn", ka: "ცვეთა, ექსპლუატაციის ვადის ამოწურვა", en: "Worn out, end of service life", ru: "Износ, истёк срок службы" },
    { id: "broken", ka: "გაუმართავი, შეკეთება არამიზანშეწონილია", en: "Broken, repair not worthwhile", ru: "Неисправно, ремонт нецелесообразен" },
    { id: "obsolete", ka: "მოძველებული", en: "Obsolete", ru: "Морально устарело" },
    { id: "lost", ka: "დაკარგული ან მოპარული", en: "Lost or stolen", ru: "Утеряно или похищено" },
    { id: "sold", ka: "გაყიდული", en: "Sold", ru: "Продано" },
    { id: "damaged", ka: "დაზიანებული (ავარია, ხანძარი, წყალი)", en: "Damaged (accident, fire, water)", ru: "Повреждено (авария, пожар, вода)" },
  ],
  repair: [
    { id: "fault", ka: "გაუმართაობა", en: "Malfunction", ru: "Неисправность" },
    { id: "damage", ka: "მექანიკური დაზიანება", en: "Physical damage", ru: "Механическое повреждение" },
    { id: "warranty", ka: "საგარანტიო შემთხვევა", en: "Warranty case", ru: "Гарантийный случай" },
  ],
  service: [
    { id: "planned", ka: "გეგმიური ტექმომსახურება", en: "Planned maintenance", ru: "Плановое ТО" },
    { id: "cleaning", ka: "წმენდა", en: "Cleaning", ru: "Чистка" },
    { id: "calibration", ka: "დაკალიბრება, შემოწმება", en: "Calibration, verification", ru: "Калибровка, поверка" },
    { id: "inspection", ka: "დათვალიერება", en: "Inspection", ru: "Осмотр" },
  ],
  transfer: [
    { id: "redistribution", ka: "გადანაწილება ობიექტებს შორის", en: "Redistribution between sites", ru: "Перераспределение между объектами" },
    { id: "opening", ka: "ახალი ობიექტის გახსნა", en: "New site opening", ru: "Открытие нового объекта" },
    { id: "closing", ka: "ობიექტის დახურვა", en: "Site closing", ru: "Закрытие объекта" },
    { id: "return", ka: "საწყობში დაბრუნება", en: "Return to warehouse", ru: "Возврат на склад" },
  ],
  receive: [
    { id: "purchase", ka: "შესყიდვა", en: "Purchase", ru: "Покупка" },
    { id: "lease", ka: "იჯარა, ლიზინგი", en: "Lease", ru: "Аренда, лизинг" },
    { id: "initial", ka: "საწყისი აღრიცხვა", en: "Initial registration", ru: "Первичный учёт" },
    { id: "supplier", ka: "მომწოდებლისგან უფასოდ", en: "Free from a supplier", ru: "Безвозмездно от поставщика" },
  ],
};

/**
 * Protocol of acts: for every step, the fields that may be made required.
 * "photo" means at least one photo; the other keys are fields of the step's form.
 */
export const PROTOCOL = {
  receive: ["photo", "docNo", "supplier", "cost", "serials", "warranty", "room", "holder", "note"],
  transfer: ["photo", "docNo", "reason", "carrier", "vehicle", "expectedAt", "note"],
  accept: ["photo", "note"],
  assign: ["photo", "holder", "room", "note"],
  commission: ["photo", "room", "note"],
  reserve: ["photo", "note"],
  repair: ["photo", "reason", "vendor", "expectedAt", "note"],
  repair_done: ["photo", "vendor", "cost", "note"],
  service: ["photo", "reason", "vendor", "cost", "note"],
  dispose: ["photo", "docNo", "note"],
  approve: ["note"],
  audit: ["photo", "note"],
  request: ["photo", "unit"],
};
export const DEFAULT_PROTOCOL = { dispose: ["photo"] };

/** Repair requests: priority → hours to resolve (editable in settings). */
export const PRIORITIES = ["urgent", "high", "normal", "low"];
export const REQUEST_STATUS = ["new", "assigned", "in_progress", "waiting", "done", "cancelled"];
export const REQUEST_OPEN = ["new", "assigned", "in_progress", "waiting"];
export const CONTRACTOR_KINDS = ["service", "supplier", "it", "other"];
/** IT records next to the equipment: software licenses, SIM cards, domains, TLS certificates, subscriptions. */
export const ASSET_KINDS = ["license", "sim", "domain", "cert", "subscription"];
export const SECRET_FIELDS = ["key", "pin", "puk", "password"];
export const MAX_PHOTOS = 10;

export const DEFAULT_SETTINGS = {
  currency: "GEL",
  invPattern: "{site}-{seq:5}",
  receiveState: "in_stock",
  acceptState: "in_service",
  transferNeedsAccept: true,
  disposeNeedsApproval: true,
  disposeFourEyes: true,
  disposePhoto: true,
  serviceDays: 180,
  warrantyWarnDays: 30,
  reasons: DEFAULT_REASONS,
  templates: DEFAULT_TEMPLATES,
  map: { provider: "osm", googleKey: "", center: [41.7151, 44.8271], zoom: 7 },
  company: { name: "", legalName: "", taxId: "", address: "", phone: "" },
  security: { require2fa: false, historyYears: 3 },
  protocol: DEFAULT_PROTOCOL,
  sla: { urgent: 4, high: 24, normal: 72, low: 168 },
  // Straight-line depreciation: from the first day of the month after acquisition, to the salvage value.
  depreciation: { lifeYears: 5, salvagePct: 0, start: "next_month" },
};

/** Permissions of an account: an administrator has all of them, staff those on the account. */
export function permsOf(user) {
  if (user?.kind === "admin") return new Set(PERMS);
  return new Set((user?.perms ?? []).filter((p) => STAFF_PERMS.includes(p)));
}
/** Only known staff permissions survive an edit. */
export const cleanPerms = (list) => [...new Set((Array.isArray(list) ? list : []).filter((p) => STAFF_PERMS.includes(p)))];

/** Pick a value of a multilingual field: wanted language, then ka, en, ru, then any. */
export function L(v, lang) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  return v[lang] || v.ka || v.en || v.ru || Object.values(v).find(Boolean) || "";
}

/** Money is kept in minor units with its currency. */
export const money = (minor, cur) => ({ minor: Math.round(Number(minor) || 0), cur });

