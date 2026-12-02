## Why

Глобальная подписка message.created текущего Libredesk доставляет события обоих
продуктов. Relay Clipmkr не определяет inbox и может уведомлять о чужом продукте.
Нужны отдельный бот Суфлёра и доказуемый выбор одной цели на доставку.

## What Changes

- Один router/одна подписка, разные bot/chat, одна классификация на доставку.
- Авторитетное определение inbox через read-only conversation API после HMAC.
- Точное сравнение с configured inbox; ошибки и неизвестные значения без fallback.
- Проверки матрицы маршрутизации, безопасный переход Clipmkr→Суфлёр и откат.

Это change-план. Runtime, webhook и сервисные роли в текущем запросе не меняются.

## Capabilities

### New Capabilities

- `support-telegram-inbox-routing`: раздельные Telegram-уведомления по разрешённому inbox.

### Modified Capabilities

None. Чат, почта, платежи и история остаются за границами изменения.

## Impact

Реализация принадлежит Clipmkr и VPS поддержки. Текущий репозиторий Суфлёра
хранит master-plan, ADR, контроль OpenSpec и runbook хаба. Не требуется новая
БД, runtime в web/worker или CI GitHub. Нужны выделенные bot/chat Суфлёра и
read-only API key/secret на VPS поддержки.
