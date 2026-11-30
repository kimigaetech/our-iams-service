# IAMS

Equipment accounting for retail chains in Georgia, and for any company that keeps the books of physical equipment:
receiving, shipments between sites with acceptance, assignment, repairs and maintenance, disposal with approval,
audits with a phone camera, repair requests from stores, QR labels, room and floor plans, a map of sites, IT
records, accounting registers and reports. Interface and data in Georgian, English and Russian; amounts in GEL
with conversion at the National Bank of Georgia rate.

One installation keeps the books of one company, on its own server. Administrators set it up; staff get the
actions they need, limited to their sites.

Plain Bun (HTTP, SQLite, password hashing) and `sharp` for photos. No framework, no build step.

[Русский](README_RU.md)

![Dashboard](docs/screenshots/01-dashboard.png)

| | |
|---|---|
| ![Unit card with its history](docs/screenshots/03-unit-card.png) | ![A shipment between sites](docs/screenshots/04-shipment.png) |
| ![Accounts and sign-ups waiting for approval](docs/screenshots/05-accounts.png) | ![The dashboard in Georgian](docs/screenshots/30-dashboard-georgian.png) |

Three layouts: sidebar from 1024 px, an icon rail from 640 px, top bar and bottom tabs on a phone (checked at 390,
768, 1280 and 1440 px).

| | | |
|---|---|---|
| ![Equipment on a tablet](docs/screenshots/21-equipment-tablet.png) | ![Dashboard on a phone](docs/screenshots/22-dashboard-phone.png) | ![Equipment on a phone](docs/screenshots/23-equipment-phone.png) |

```
bun install
bun run start        # the product on :8790; the first visit sets the company and its first administrator
bun run demo         # demo on :8791: one-click sign-in as the administrator or any staff, data stays in the browser
bun test             # core rules, server flows, the second factor, the Telegram bot, mail and DKIM, QR codes
```

## How it is built

```
shared/      the business logic, the same on the server and in the browser
  model.js       vocabulary: states, operations, permissions and their templates, protocol of acts, default settings
  core.js        handle(store, ctx, method, path, body): every rule of the books, accounts, notices, change log, import, reports
  instance.js    the first start, the demo accounts
  tree.js        class tree: inherited fields, examples for placeholders, dashboard tiles
  accounting.js  useful life and straight-line depreciation
  notices.js     notice kinds and texts (the bell, letters, Telegram)
  generator.js   sample data, removable in one step
  password.js    password policy with an entropy estimate
  qr.js          QR codes and Code 128 for labels and the authenticator setup
  brand.js       the product name: the one file a renamed deployment changes
server/      Bun.serve
  main.js        routes, the books, files, background jobs
  auth.js        sign-up rules, sign-in, second factor, root, confirmation, reset, invitations, sessions
  totp.js        authenticator codes (RFC 6238) and recovery codes
  telegram.js    the bot: linking accounts, codes, notices, the support chat
  support.js     conversations with the administrators, for guests too
  oauth.js       Google and Microsoft sign-in (OpenID Connect with PKCE)
  mail/          message, DKIM, DNS, SMTP (direct or relay), queue with retries, letters
  integrations.js API tokens and webhooks
  netcheck.js    daily checks of domains (RDAP) and certificates (TLS), public addresses only
  admin.js       administration: sign-in rules, mail, Telegram, support, accounts
public/      the browser app: ES modules, one CSS design system, a service worker
  js/local.js    the `demo` backend: IndexedDB store + shared/core.js
scripts/     backup.js, restore-check.js
deploy/      systemd units, Caddyfile; Dockerfile at the root
```

The books are a set of documents in SQLite on the server and in IndexedDB in the demo. Both run the same `core.js`,
so the demo behaves exactly like the product.

## The structure: class → model → unit

| level | what it is | holds |
|---|---|---|
| **class** | a kind of equipment; classes nest at any depth | fields (inherited by subclasses), example for hints, maintenance interval, useful life, code |
| **model** | a make and model inside a class | values of "model" fields, size (for room plans), price, useful life, kit of components, photo |
| **unit** | one physical item with an inventory number | state, site, room, holder, serial, "unit" fields, cost, warranty, maintenance dates |

The tree is free: rename, nest, add fields. The spine is not: that keeps operations, reports and imports the same.

## Glossary (one word, one meaning)

| state | meaning |
|---|---|
| In stock | on the books, not working |
| In use | working at its site |
| In transit | shipped, not yet accepted by the receiving site |
| Under repair | at a service company or with an engineer |
| Missing | not found by an audit or did not arrive with a shipment |
| Awaiting disposal | disposal requested, decision pending |
| Disposed | taken off the books for good |

Operations: receiving, shipment, acceptance, assignment, put into use / move to stock, repair / back from repair,
maintenance (parts, meter, next date), disposal (approval, four eyes), audit, assembly / taking apart of kits.
Every operation has a number (`2026-00042`), a printable act with named signatures and an entry in the journal.

## Settings

- **Rules**: inventory number pattern (`{site}`, `{class}`, `{yyyy}`, `{yy}`, `{seq:N}`), states after receiving and
  acceptance, acceptance of shipments, approval of disposals, maintenance and warranty, depreciation, due times of
  repair requests by priority.
- **Protocol of acts**: for every step, the fields and photo reports that become required (a photo of every
  placement, documents at receiving, photos at acceptance…).
- **Reasons** of operations in three languages.
- **Security**: the second step at every sign-in for everybody, how long the change log is kept.
- **Integrations**: API tokens and webhooks. **Data**: export and import of everything as JSON.

## People and access

- **Administrators** set the instance up and can do everything: settings, accounts, sign-up rules, mail, the bot,
  support. This is never given to staff.
- **Staff** have the permissions on their account — operations, approvals, reference data, reports, the change log —
  limited to their sites when sites are set. **Templates** (Manager, Storekeeper, Technician, Accountant, Store
  staff, Viewer, or your own) fill them in one click.
- Accounts sign in with a **login** and a password. An e-mail and a linked Telegram are optional; Google and
  Microsoft sign-in when an administrator turns it on.
- **Sign-up** is on or off. It may require an e-mail and / or Telegram; a new account gets the chosen template at
  once (auto-approval) or waits with no permissions until an administrator approves or edits it.
- **Second step**: an authenticator app (TOTP), a code by Telegram or by e-mail, with ten recovery codes; can be
  required for everybody.
- **A forgotten password**: a link by e-mail or by Telegram, as the person chooses.
- **Root**: a file `ADMIN.env` next to the app with `LOGIN=` and `PASSWORD=` lines, read at every sign-in.

## Support

Everybody can write to the administrators, signed in or not (a guest keeps the conversation in the browser). A new
message goes to the support chat in Telegram, to the administrators' bell and to the support address; the answer
goes back by Telegram or e-mail. A reply to the bot's message in the support chat lands in the conversation.
WhatsApp and e-mail are offered to continue outside the site, with the number of the conversation. From a
conversation an administrator can hand over a password reset link.

## Telegram

Administration → Telegram: the token from @BotFather, polling (works behind any network) or a webhook
(`POST /api/telegram/webhook` with a secret header). `/bind <code>` in a group makes it the support chat. People link
Telegram in the profile; codes, password links and notices come there.

## Mail

Administration → Mail. Three modes: **log** (nothing is sent; letters are readable in the administration, for
development), **relay** (through the provider's SMTP server, port 587 with STARTTLS or 465 with TLS) and **direct**
(to the recipients' servers on port 25, signed with DKIM; the page checks SPF, DKIM, DMARC, A and PTR records).

## Demo

`bun run demo` starts the server with `--demo`. The sign-in page lists the administrator and staff by template; one
click signs in. The books live in IndexedDB of that browser. "Reset demo" starts over; "First steps → Fill with
sample data" makes a chain with three years of history.

A reference database: export the books (Settings → Data → Download JSON) and save it as `data/reference.json` on the
demo server; every new demo starts from it.

## API

Settings → Integrations makes tokens; `/api/v1/<path>` with `Authorization: Bearer iams_…` answers like the app's
own API with the permissions given to the token. Webhooks POST events signed with HMAC-SHA256. The help page "API
and webhooks" lists the endpoints.

## Running it

- Behind HTTPS (`deploy/Caddyfile`), with `APP_URL` set: cookies become `Secure`, links in letters point there.
- As a service: `deploy/iams.service`; or `docker build -t iams .` and run it with a volume on `/data`.
- Data: `DATA_DIR/iams.sqlite` and `DATA_DIR/files/`. The key that seals secrets: `DATA_DIR/secret.key` or
  `SECRET_KEY`.
- Backups: `bun scripts/backup.js --keep 14` (a consistent copy while the server runs, and the photos);
  `bun scripts/restore-check.js` proves the newest copy opens. `deploy/iams-backup.timer` runs both daily.
  **Keep the key apart from the backups**: without it the sealed secrets cannot be read back.
- Monitoring: `GET /api/health` (liveness), `GET /api/metrics` (Prometheus text; set `METRICS_TOKEN`).

## Brand

The product name, the logo letters, the domain, an optional "Powered by" link and the "What's new" panel are in
`shared/brand.js`. The company name comes from the settings.

## License

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md): free for personal, educational,
research, charitable and government use. Business use needs a commercial license, which also allows keeping changes
private: see [COMMERCIAL.md](COMMERCIAL.md) ([на русском](COMMERCIAL_RU.md)). Third-party components:
[THIRD_PARTY.md](THIRD_PARTY.md).
