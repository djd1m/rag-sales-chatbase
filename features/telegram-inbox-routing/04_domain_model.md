# Domain model: уведомление поддержки

## Event

Ключ: fixed helpdesk instance + message.created + подписанный payload.uuid.
Поля: message UUID, conversation UUID, first_received_at (часы relay), state,
resolve_attempts, next_due, decision_kind, decided_at. Ни raw body, ни PII/токенов.
Повтор того же event не создаёт работу; иной conversation UUID под тем же key —
409 conflict и безопасный счётчик. Разные сообщения одного диалога имеют разные keys.

## Routing decision

Ровно одно атомарное решение на event: normal(product) либо fallback(both).
До решения lookup можно повторять; после решения набор целей заморожен. Дубликат
webhook не вызывает новый lookup/переопределение. Новое сообщение того же диалога
самостоятельно разрешает текущий inbox. Не заявлять event-time classification.

## Destination delivery

Уникальный ключ (event_key, product). Snapshot: ожидаемые bot ID/chat ID и вид
уведомления, без токена. Состояния pending → inflight → accepted, retry_wait
или blocked; явное решение оператора — closed_unconfirmed. accepted только после валидации Telegram и локального COMMIT.
У fallback две независимые строки. Одна accepted не повторяется из-за сбоя другой.
Config mismatch с замороженным bot/chat → blocked и ручная проверка, без автопереноса.

## Invariants

- 204 допустим только после COMMIT event либо подтверждения существующего key.
- Routing decision и создание всех destination rows — одна транзакция.
- Pending/blocked не удаляются по таймеру или TTL.
- Дубликаты в пределах30суток после terminal accepted/closed_unconfirmed не создают новую работу;
  после очистки tombstone старый дубль может вновь восприниматься новым.
- Lease claim/update транзакционны, с попыткой/fencing version; рестарт восстанавливает
  истёкший inflight. Не держать SQL-транзакцию во время HTTP. Это не устраняет
  окно внешнего успеха и crash, поэтому внешние дубли остаются явной границей.


## Списания попыток и операторское завершение

Claim до внешнего HTTP сохраняет consumed ordinal, attempted_at,
first_attempt_at/deadline и min_next_due; expiry lease не возвращает ordinal.
Только отдельная audited manual attempt может обойти исчерпанный auto budget;
provider cooldown остаётся, idempotent manual request ID не повторяется.
Closed_unconfirmed хранит actor/time/enum reason и освобождает active cap без
ложного accepted. Event terminal, когда все targets accepted/closed_unconfirmed;
30-day dedup отсчитывается от terminal time. Blocked не становится terminal по TTL.

Backup cutoff и live cutover — отдельная модель восстановления. Старый snapshot
не содержит поздние COMMIT; paused restore требует сверки отсутствующих identities,
а не только старых accepted. Нет источника метаданных — явный RPO/gap и решение
оператора, без обещания восстановить недостающие jobs.
