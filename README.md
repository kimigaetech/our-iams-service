# KimigaeTech IAMS

Equipment accounting for retail chains, as a service: receiving, shipments between stores with acceptance,
repairs and maintenance, disposal with approval, audits with a phone camera, repair requests from stores, QR
labels, floor plans, a map of sites, IT records and accounting registers. For clients in the USA, the European
Union and Georgia; interface and data in Georgian, English and Russian.

A client signs up, creates organizations (one per company) and adds its people inside each of them. Every
organization has its own database, its own plan and, if needed, its own card or company details for invoices.
The team of the platform sees every organization and its owner, keeps the plans and their limits, and the site.

Plain Bun (HTTP, SQLite, password hashing) and `sharp` for photos. No framework, no build step.

**Live:** https://iams.kimigae.tech · `bun run demo` shows every role with one click (below).

[Русский](README_RU.md)

![The main page](docs/screenshots/01-landing.png)

| Organizations of a client | Plan, usage and payment of one organization |
|---|---|
| ![Organizations with usage of their plans](docs/screenshots/04-client-orgs.png) | ![Plan, limits and the short address](docs/screenshots/05-org-plan.png) |
| **How to pay: a saved card, a provider, a transfer** | **An invoice as a document** |
| ![Payment choice: Bank of Georgia, transfer, PayPal](docs/screenshots/06-pay-dialog.png) | ![Invoice with the seller, the buyer and the tax note](docs/screenshots/07-invoice.png) |
| **The console of the team** | **One organization in the console** |
| ![Revenue, open invoices, organizations by status and region](docs/screenshots/08-console.png) | ![Owner, plan, overrides, invoices and usage](docs/screenshots/09-console-org.png) |
| **The books inside an organization** | **Access of support, given by the organization** |
| ![The dashboard of Batumi Market](docs/screenshots/12-org-books.png) | ![Support access for a number of days](docs/screenshots/13-org-support-access.png) |

| The client, on a phone | Store staff, on a phone | The console, on a phone |
|---|---|---|
| ![Organizations on a phone](docs/screenshots/21-client-orgs-phone.png) | ![Repair requests of a store](docs/screenshots/23-store-staff-phone.png) | ![Console overview on a phone](docs/screenshots/24-console-phone.png) |

More in [docs/screenshots](docs/screenshots): pricing, the demo sign-in, plans, payment settings, the Paddle test
checkout, a tablet. `bun tools/shots-saas.js` is not part of the repository; the shots come from `bun run demo`.

## Run locally

```sh
bun install
bun run demo     # :8791, sample platform, every account on the sign-in page, fresh data on each start
bun run start    # :8790, an empty platform; the server log prints a one-time link for its first owner
bun test         # 37 tests: the books, the platform end to end, plans and taxes, mail, QR, TOTP, Telegram
```

### The demo

`bun run demo` starts the platform with the data it would have after a few months of work. Payments go through
local test pages of the providers (`/mockpay/…`) that sign their webhooks the way the real ones do, so the whole
path runs: checkout → webhook → invoice paid → organization active. Letters are kept, not sent: Console → Sign-in
and mail → Mail.

| Who | Login | Sees |
|---|---|---|
| Owner of the platform | `tamar` | Everything: organizations, clients, invoices, plans, the site, the team, payments, cells |
| Support | `lela` | Conversations, organizations, a look inside one when it gives access |
| Billing | `giorgi` | Plans, overrides, invoices, payments, refunds |
| Client, Georgia | `nino` | Batumi Market (Business, paid by a saved Bank of Georgia card), Kutaisi Stores (read-only after the trial) |
| Client, EU | `anna` | Keller Haushaltswaren on trial; pays through Paddle, or by invoice as a company with a VAT number |
| Client, USA | `mike` | Brooks Hardware, a yearly plan whose renewal is unpaid; pays through PayPal |
| People of Batumi Market | `keti`, `dato`, `irma` | A store, a technician, an accountant: sign-in by login at `/o/1001` |

## How it works

| Level | Who | Where |
|---|---|---|
| **Platform** | the team of KimigaeTech: owner, support, billing, content, viewer | `/#/console…` |
| **Client** | an account with e-mail, a second factor, Google or Microsoft sign-in; a country, billing details, saved cards | `/#/`, `/#/billing` |
| **Organization** | the books of one company; its people sign in with a login inside it | `/o/<number>/` (a short name `/o/<name>` with an active plan) |

- **Cells.** Organizations live in cells, one SQLite file each, next to their photos and backups. The center keeps
  accounts, plans and money and talks to a cell with signed commands; an organization moves between cells with
  its data. One cell during the beta (Contabo, Germany).
- **The bridge.** "Open" signs the client into its organization as the owner, with a token signed by the cell's
  key and valid once. Support gets in the same way, only while the organization's administrator allows it, with a
  banner and a record in the log.
- **Plans.** Limits (units, sites, accounts, storage, API tokens, webhooks) and parts of the product. The client's
  overrides apply to all its organizations, an organization's own come on top: a price, a discount, a limit, a
  longer trial. A write that would grow past a limit is rolled back; reading and export are never stopped.
- **Life of an organization.** Trial → active → payment due (grace) → read-only → suspended. Paying brings it back.
- **Money.** Our own ledger is the source of truth: invoices `KT-<year>-<n>`, payments, refunds, saved cards.
  Providers only move money:

| Provider | For | How |
|---|---|---|
| Paddle | USA, EU | the seller of record: adds and pays sales tax and EU VAT |
| Bank of Georgia | Georgia | cards in GEL; the card is saved and renews the next period by itself |
| PayPal | everybody | orders, captured when the payer comes back |
| Bank transfer | companies | the invoice shows the bank details; the team marks it paid |
| Stripe | — | the adapter is there, off by default |

- **Jurisdiction.** The installation is Georgian or American: it decides the law of the terms and how money reaches
  the seller by default (a Georgian installation takes Georgian cards through Bank of Georgia). Private persons in
  the EU pay only through Paddle; EU companies with a VAT number get the reverse charge.
- **Documents.** Terms, privacy policy, data processing agreement, addenda for the EU and the USA. A new version
  is published in the console; clients accept it at their next sign-in.

## How it is built

```
shared/      the business logic, the same on the server and in the browser
  core.js        handle(store, ctx, method, path, body): every rule of the books
  plans.js       limits, features, overrides, statuses
  jurisdiction.js  installations, regions, providers by region, taxes
server/
  main.js        the center with its local cell; --cell, --demo
  center.js      clients, the team, organizations, the console, content, documents
  cell.js        organizations of a region: create, entitlements, usage, export, import, move
  org.js         one organization: its database, sign-in, the books, photos, API and webhooks
  billing/       ledger.js, providers.js (Paddle, Bank of Georgia, PayPal, Stripe), mock.js (the stand-in)
  auth.js        accounts, sign-in, second factor, reset, invitations; the same for the platform and organizations
  legal/         the first versions of the documents
  demo.js        the data of `bun run demo`
public/      the browser app: ES modules, one CSS design system
  js/platform.js the site, the client area and the console; js/app.js the app of an organization
tests/       platform.test.js runs the real server, a second cell on another process and the stand-in
```

## Running it

- Behind HTTPS with `APP_URL` set. Data: `DATA_DIR/center.sqlite`, `DATA_DIR/cells/<cell>/orgs/<id>/`.
- `SECRET_KEY` seals secrets (provider keys, authenticator secrets); every cell of a platform uses the same one.
- A second cell: the same code with `bun run cell` (`CELL_ID`, `CELL_REGION`, `CELL_SECRET`, `APP_URL`), added in
  Console → Cells.
- Payment providers: Console → Payments and seller. Webhooks go to `/api/pay/<provider>/webhook`; for Paddle set
  the default payment link to `/pay/paddle`.
- Backups: `bun scripts/backup.js --keep 14` copies the center and every organization consistently while the
  server runs; `bun scripts/restore-check.js` opens the newest copy.
- Monitoring: `GET /api/health`, `GET /api/metrics` (Prometheus text; `METRICS_TOKEN`).

## License

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). KimigaeTech runs this service under
the exception listed in [COMMERCIAL.md](COMMERCIAL.md) ([на русском](COMMERCIAL_RU.md)). Third-party components:
[THIRD_PARTY.md](THIRD_PARTY.md).
