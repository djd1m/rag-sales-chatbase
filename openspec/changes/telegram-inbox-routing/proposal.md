## Why

Глобальный message.created не содержит inbox, а sender не повторяет non-2xx.
Синхронный router с отказом при lookup/Telegram error может потерять уведомление.
Владелец одобрил очередь, повторы и marked fallback обоим ботам.

## What Changes

- Один router/одна подписка, durable SQLite enqueue до ACK и dedup message UUID.
- Resolver retries 0/1/5/15 минут; normal своей цели либо marked fallback обеим.
- Frozen event decision и независимые durable retries каждой цели Telegram.
- Crash recovery, retained blocked, backup/paused restore, queue-safe rollback.
- Метрики и независимое наблюдение хаба, без обещания внешнего exactly-once.

Это пересмотр плана. Runtime и webhook в этом запросе не меняются.

## Capabilities

### New Capabilities

- `support-telegram-inbox-routing`: durable уведомления с inbox routing и escalation.

### Modified Capabilities

None. Чат, почта, платежи и история остаются за границами изменения.

## Impact

Реализация в Clipmkr/VPS поддержки, около12files, новый persistent relay volume,
SQLite и worker lifecycle. В Суфлёре master-plan/ADR/OpenSpec/runbook. Tier L.
Нужны два bot/chat, minimal service API pair, Node/SQLite capability и независимый
monitoring хаба. Не требуется новая серверная БД или CI GitHub.
