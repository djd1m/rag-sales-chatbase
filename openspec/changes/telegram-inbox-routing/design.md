## Context

Message.InboxID json:"-". Подписанные message UUID/conversation UUID позволяют
unique event identity, GET conversation даёт inbox. Sender не повторяет ошибки.
Owner approved durable retry + marked fallback both. Tier L, design-only now.

## Goals / Non-Goals

После durable enqueue не терять работу при рестарте: normal одной цели или
fallback двум после окна повторов; accepted цели не повторять из-за другой.
Pre-send attempt debit/no refund/ordinal intervals prevent crash budget reset and overdue burst.
Audited manual single-attempt retry and closed_unconfirmed preserve history/capacity.
Exactly-once Telegram, delivery до ingress COMMIT и потеря VPS/диска не гарантируются.
Приложение Суфлёра и backend Libredesk не меняются.

## Decisions

ADR-001: одна подписка/router, одно замороженное решение на unique message event.
ADR-002: SQLite WAL/FULL,204послеCOMMIT,0/1/5/15мин lookup; две отдельные цели
fallback при final unresolved. Delivery retries0/1/5/15мин/1ч/6ч max6/24ч,
retry_after lowerbound, permanent/exhausted→retained blocked. No tokens/PII in DB.
DDD event/decision/delivery и named tests связаны с TASK1…7 feature plan.

## Risks / Trade-offs

Общий процесс хранит оба токена. SQLite/COMMIT boundary требует реальных crash
и дисковых тестов, backup с WAL и paused restore. Telegram timeout/crash после
внешнего успеха может дать дубль, локальный unique не обеспечивает exactly-once.
Dedup retention30суток; pending/blocked не очищаются. До durable ingress sender
всё ещё может потерять уведомление, требуется независимое наблюдение хаба.

## Migration Plan

На хабе подготовить обе цели, API pair и том/UID. Queue-aware relay с paused
worker на старом endpoint/секрете/одной подписке, проверить COMMIT/restart/readback.
Затем unpause и drain pending. Rollback только queue-compatible; при проблеме
paused worker и сохранённый том, не возврат sync/unfiltered code. После restore
сначала сверить неоднозначные sends и пропущенные post-snapshot события,
сохранить liveDB/cutoff/cutover и авторизованный metadata source. Если источник
недоступен — явный RPO/gap/решение оператора, не заявление сохранения всех ACK.

## Open Questions

Release inputs: bot/chat Суфлёра, service API pair, runtime capability, ресурсный
запас и независимый alert sink/ответственный оператор хаба. Без них выпуск блокирован.
