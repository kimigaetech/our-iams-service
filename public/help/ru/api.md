# API и вебхуки

## Токены

Настройки → Интеграции → **Новый токен**. У токена те права, что вы ему дали (никаких — только чтение), и срок действия. Он показывается один раз; храните его как пароль.

```
curl -H "Authorization: Bearer iams_…" https://iams.example.ge/api/v1/units?site=SITE_ID&limit=100
```

## Методы

| Метод и путь | Что |
|---|---|
| GET /api/v1/boot | классы, модели, объекты, помещения, сотрудники, настройки |
| GET /api/v1/units | список: state, site, class, model, holder, q, code, limit, offset |
| GET /api/v1/units/{id} | единица с операциями |
| GET /api/v1/ops, /ops/{id} | операции |
| POST /api/v1/ops | операция: kind, unitIds и поля её акта |
| POST /api/v1/ops/{id}/accept | приём отправки |
| GET, POST /api/v1/requests | заявки на ремонт |
| POST /api/v1/import/units | загрузка строк (dryRun — проверка) |
| GET /api/v1/reports/movements, /reports/costs | строки отчётов за период (from, to в мс) |
| GET, POST, PATCH /api/v1/sites, /models, /classes, /employees, /contractors | справочники |

Ответы в JSON; ошибки — `{"error": "err.code", "params": {…}}` с HTTP-статусом. Не больше 600 запросов в минуту на токен.

## Вебхуки

Настройки → Интеграции → **Новый вебхук**: адрес и события (операция создана или изменена, заявка создана или изменена, единицы загружены). Каждая доставка — POST с JSON:

```
{ "id": "…", "event": "op.created", "at": "2026-11-30T10:00:00Z", "data": { "id": "…", "no": "2026-00042", "kind": "transfer", "status": "in_transit" } }
```

Проверка подписи: `X-IAMS-Signature` равен `sha256=` + HMAC-SHA256 от `<X-IAMS-Timestamp>.<тело>` с секретом вебхука. Отвечайте 2xx; при других ответах доставка повторяется 48 часов.
