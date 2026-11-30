// `bun run demo`: the platform as it looks after a few months of work. The team of the platform, clients from
// Georgia, the EU and the USA, their organizations in every state of their life (paid, on trial, unpaid,
// read-only), invoices and payments through the providers, people of a store, support conversations.
// Every account is one click away on the sign-in page; payments go through the stand-in pages (/mockpay).
import { newId } from "./http.js";

const DAY = 86400e3;
const PASSWORD = `Kimigae-Demo-${new Date().getFullYear()}`;
const l = (en, ru, ka) => ({ en, ru, ka });

export async function seedDemo({ center, ledger, db, local, appUrl }) {
  const now = Date.now();
  const accounts = [];
  const make = async (b, kind) => {
    const r = await center.auth.addAccount({ ...b, password: PASSWORD, kind }, { id: null, name: "demo", lang: "en" });
    if (r instanceof Response) throw new Error(`demo: ${b.login} ${await r.text()}`);
    db.query("UPDATE users SET email_verified_at = ?, created_at = ?, lang = ? WHERE id = ?").run(now, now - (b.age ?? 90) * DAY, b.lang ?? "en", r.user.id);
    return center.auth.userBy.id(r.user.id);
  };

  // ---------- the team ----------
  const team = [
    ["tamar", "Tamar Gelashvili", "owner", l("Owner of the platform", "Владелец платформы", "პლატფორმის მფლობელი")],
    ["lela", "Lela Abashidze", "support", l("Support: conversations, a look inside", "Поддержка: обращения, вход внутрь", "მხარდაჭერა: მიმართვები, შიგნით შესვლა")],
    ["giorgi", "Giorgi Tsiklauri", "billing", l("Billing: plans, invoices, refunds", "Финансы: тарифы, счета, возвраты", "ფინანსები: ტარიფები, ინვოისები, დაბრუნებები")],
    ["ana", "Ana Kapanadze", "content", l("Content: the site and documents", "Контент: сайт и документы", "კონტენტი: საიტი და დოკუმენტები")],
  ];
  for (const [login, name, role, note] of team) {
    const u = await make({ login, name, email: `${login}@kimigae.tech.demo` }, "team");
    center.makeTeam(u.id, role);
    accounts.push({ group: "team", login, name, password: PASSWORD, role: { owner: l("Owner", "Владелец", "მფლობელი"), support: l("Support", "Поддержка", "მხარდაჭერა"), billing: l("Billing", "Финансы", "ფინანსები"), content: l("Content", "Контент", "კონტენტი") }[role], note, tone: role === "owner" ? "accent" : "info" });
  }

  // ---------- clients ----------
  const docs = center.legalCurrent();
  async function clientOf({ login, name, country, region, kind, legalName, taxId, vatId, address, lang }) {
    const u = await make({ login, name, email: `${login}@example.com`, lang }, "client");
    db.query("UPDATE accounts SET kind = ?, legal_name = ?, tax_id = ?, vat_id = ?, country = ?, region = ?, address = ? WHERE id = ?").run(kind, legalName ?? null, taxId ?? null, vatId ?? null, country, region, address ?? null, u.id);
    for (const d of docs) db.query("INSERT OR IGNORE INTO accepts(user_id, doc_id, at) VALUES (?, ?, ?)").run(u.id, d.id, now - 60 * DAY);
    return center.auth.userBy.id(u.id);
  }
  const nino = await clientOf({ login: "nino", name: "Nino Beridze", country: "GE", region: "GE", kind: "company", legalName: "Batumi Market LLC", taxId: "445566778", address: "Chavchavadze St 12, Batumi", lang: "ka" });
  const anna = await clientOf({ login: "anna", name: "Anna Keller", country: "DE", region: "EU", kind: "company", legalName: "Keller Haushaltswaren GmbH", vatId: "DE287654321", address: "Torstraße 140, 10119 Berlin", lang: "en" });
  const mike = await clientOf({ login: "mike", name: "Mike Brooks", country: "US", region: "US", kind: "person", address: "418 Main St, Boise, ID 83702", lang: "en" });

  const org = async (owner, b) => {
    const o = await center.createOrg({ ...owner, strong: true }, { sample: true, ...b });
    db.query("UPDATE orgs SET created_at = ? WHERE id = ?").run(now - (b.age ?? 30) * DAY, o.id);
    return o;
  };
  /** A paid period: the invoice, a payment through the provider, dates moved into the past. */
  async function paid(o, provider, { method, paidAgo }) {
    const inv = ledger.issue(center.orgRow(o.id));
    db.query("INSERT INTO checkouts(id, invoice_id, provider, ref, save, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(newId(), inv.id, provider, `${provider}-${inv.id}`, method ? 1 : 0, now);
    await ledger.settle(provider, { type: "paid", invoiceId: inv.id, ref: `${provider}-${inv.id}`, amount: provider === "paddle" ? Math.round(inv.subtotal * 1.19) : inv.total, currency: inv.currency, method });
    db.query("UPDATE invoices SET created_at = ?, paid_at = ? WHERE id = ?").run(now - (paidAgo + 3) * DAY, now - paidAgo * DAY, inv.id);
    db.query("UPDATE payments SET at = ? WHERE invoice_id = ?").run(now - paidAgo * DAY, inv.id);
    return inv;
  }

  // Nino, Georgia: a chain of stores on Business, paid by a saved Bank of Georgia card; a second, smaller company
  // whose trial ended unpaid.
  const batumi = await org(nino, { name: "Batumi Market", plan: "business", age: 75 });
  db.query("UPDATE orgs SET status = 'active', trial_until = ?, period_end = ? WHERE id = ?").run(now - 61 * DAY, now - 40 * DAY, batumi.id);
  const card = { label: "VISA 411111******1111", data: { parentOrderId: "demo-parent-order" }, expires: "12/30" };
  await paid(batumi, "bog", { method: card, paidAgo: 40 });
  await paid(batumi, "bog", { paidAgo: 10 });
  db.query("UPDATE orgs SET slug = 'batumi-market' WHERE id = ?").run(batumi.id);
  const setup = await ledger.consoleApi(
    new Request(`${appUrl}/x`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orgId: batumi.id, lines: [{ text: "Setup and import of 1 200 units from spreadsheets", amount: 45000 }] }) }),
    new URL(`${appUrl}/x`), "invoices", "POST", { name: "Giorgi Tsiklauri" }, () => {}).then((r) => r.json());
  await ledger.settle("transfer", { type: "paid", invoiceId: setup.id, ref: "TBC-2611-0042", amount: setup.total, currency: setup.currency });
  db.query("UPDATE invoices SET created_at = ?, paid_at = ? WHERE id = ?").run(now - 70 * DAY, now - 66 * DAY, setup.id);
  db.query("UPDATE payments SET at = ?, by = ? WHERE invoice_id = ?").run(now - 66 * DAY, "Giorgi Tsiklauri", setup.id);

  const kutaisi = await org(nino, { name: "Kutaisi Stores", plan: "start", age: 17 });
  db.query("UPDATE orgs SET status = 'readonly', trial_until = ?, status_at = ? WHERE id = ?").run(now - 3 * DAY, now - 3 * DAY, kutaisi.id);

  // Anna, Germany: on trial, a company with a VAT number.
  const keller = await org(anna, { name: "Keller Haushaltswaren", plan: "start", age: 5 });
  db.query("UPDATE orgs SET trial_until = ? WHERE id = ?").run(now + 9 * DAY, keller.id);

  // Mike, the USA: a yearly Network plan paid through PayPal a year ago; the renewal is not paid yet.
  const brooks = await org(mike, { name: "Brooks Hardware", plan: "network", period: "y", age: 380 });
  db.query("UPDATE orgs SET status = 'active', trial_until = ?, period_end = ? WHERE id = ?").run(now - 380 * DAY, now - 367 * DAY, brooks.id);
  db.query("UPDATE orgs SET overrides = ? WHERE id = ?").run(JSON.stringify({ discount: 15, note: "Early customer, 15% for two years" }), brooks.id);
  await paid(brooks, "paypal", { paidAgo: 367 });
  db.query("UPDATE orgs SET status = 'past_due', status_at = ? WHERE id = ?").run(now - 2 * DAY, brooks.id);
  const open = ledger.issue(center.orgRow(brooks.id));
  db.query("UPDATE invoices SET created_at = ?, due_at = ? WHERE id = ?").run(now - 5 * DAY, now - 2 * DAY, open.id);

  for (const o of [batumi, kutaisi, keller, brooks]) await center.pushEnt(o.id);

  // ---------- people of Batumi Market ----------
  const books = local.get(batumi.id);
  const people = [
    ["keti", "Keti Nakashidze", "staff", "store", l("Store staff: requests and acceptance", "Магазин: заявки и приёмка", "მაღაზია: განაცხადები და მიღება")],
    ["dato", "Dato Meladze", "staff", "technician", l("Technician: repairs and maintenance", "Техник: ремонты и ТО", "ტექნიკოსი: შეკეთება და მომსახურება")],
    ["irma", "Irma Jgerenaia", "staff", "accountant", l("Accountant: registers and reports", "Бухгалтер: ведомости и отчёты", "ბუღალტერი: უწყისები და ანგარიშები")],
  ];
  for (const [login, name, kind, template, note] of people) {
    const r = await books.auth.addAccount({ login, name, password: PASSWORD, kind, template }, { id: nino.id, name: nino.name, lang: "ka" });
    if (r instanceof Response) throw new Error(`demo: ${login} ${await r.text()}`);
    accounts.push({ group: "org", org: batumi.n, login, name, password: PASSWORD, role: l("Batumi Market", "Batumi Market", "Batumi Market"), note, tone: "mute" });
  }
  books.config.set("support", { until: now + 7 * DAY, by: nino.name });

  accounts.splice(team.length, 0,
    { group: "client", login: "nino", name: "Nino Beridze", password: PASSWORD, role: l("Georgia", "Грузия", "საქართველო"), note: l("Two companies: one paid by card, one read-only", "Две компании: одна оплачена картой, другая только для чтения", "ორი კომპანია: ერთი გადახდილია ბარათით, მეორე მხოლოდ საკითხავი"), tone: "good" },
    { group: "client", login: "anna", name: "Anna Keller", password: PASSWORD, role: l("EU", "ЕС", "ევროკავშირი"), note: l("On trial: pay through Paddle or by invoice", "Пробный: оплата через Paddle или по счёту", "საცდელი: გადახდა Paddle-ით ან ინვოისით"), tone: "info" },
    { group: "client", login: "mike", name: "Mike Brooks", password: PASSWORD, role: l("USA", "США", "აშშ"), note: l("Renewal not paid: pay with PayPal", "Продление не оплачено: оплатите через PayPal", "განახლება გადაუხდელია: გადაიხადეთ PayPal-ით"), tone: "warn" });

  // ---------- support ----------
  const thread = (no, userId, name, contact, email, status, msgs, ago) => {
    const id = newId();
    db.query("INSERT INTO support_threads(id, no, user_id, name, contact, email, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, no, userId, name, contact, email, status, now - ago * DAY, now - (ago - 0.1) * DAY);
    msgs.forEach(([side, author, text], i) => db.query("INSERT INTO support_messages(thread_id, side, author, text, via, at) VALUES (?, ?, ?, ?, 'site', ?)").run(id, side, author, text, now - (ago - i * 0.05) * DAY));
  };
  thread(1, nino.id, nino.name, nino.email, nino.email, "answered", [["user", nino.name, "Can we import the units of our second company from Excel?"], ["staff", "Lela Abashidze", "Yes: Equipment → Import accepts .xlsx and .csv. I opened your access for 7 days to check the columns with you."]], 12);
  thread(2, mike.id, mike.name, mike.email, mike.email, "open", [["user", mike.name, "Our yearly renewal failed, the card expired. How do I pay?"]], 1);
  thread(3, null, "Sophie Martin", "sophie@boutique.example", "sophie@boutique.example", "open", [["user", "Sophie Martin", "Do you support stores in France? Prices in EUR?"]], 0.3);

  await center.refreshUsage();
  return accounts;
}
