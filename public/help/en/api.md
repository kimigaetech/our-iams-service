# API and webhooks

## Tokens

Settings → Integrations → **New token**. A token has the permissions you give it (none: read only), and an expiry. It is shown once; keep it like a password.

```
curl -H "Authorization: Bearer iams_…" https://iams.example.ge/api/v1/units?site=SITE_ID&limit=100
```

## Endpoints

| Method and path | What |
|---|---|
| GET /api/v1/boot | classes, models, sites, rooms, employees, settings |
| GET /api/v1/units | list: state, site, class, model, holder, q, code, limit, offset |
| GET /api/v1/units/{id} | a unit with its operations |
| GET /api/v1/ops, /ops/{id} | operations |
| POST /api/v1/ops | an operation: kind, unitIds and the fields of its act |
| POST /api/v1/ops/{id}/accept | acceptance of a shipment |
| GET, POST /api/v1/requests | repair requests |
| POST /api/v1/import/units | import rows (dryRun to check) |
| GET /api/v1/reports/movements, /reports/costs | report rows for a period (from, to in ms) |
| GET, POST, PATCH /api/v1/sites, /models, /classes, /employees, /contractors | reference data |

Answers are JSON; errors are `{"error": "err.code", "params": {…}}` with an HTTP status. At most 600 requests a minute per token.

## Webhooks

Settings → Integrations → **New webhook**: a URL and the events (operation created or updated, request created or updated, units imported). Each delivery is a POST with a JSON body:

```
{ "id": "…", "event": "op.created", "at": "2026-11-30T10:00:00Z", "data": { "id": "…", "no": "2026-00042", "kind": "transfer", "status": "in_transit" } }
```

Check the signature: `X-IAMS-Signature` is `sha256=` + HMAC-SHA256 of `<X-IAMS-Timestamp>.<body>` with the webhook's secret. Answer 2xx; other answers are retried for 48 hours.
