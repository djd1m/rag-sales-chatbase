# ADR-001: один router и замороженное решение на сообщение

## Status
Proposed, amended owner decision. Название файла сохранено для lineage.

## Context

Webhook не содержит inbox_id. Два relay с независимым lookup могут увидеть
разные inbox и уведомить оба продукта одной доставкой. Ранее выбран один
синхронный router, но он терял уведомление при ошибке API/Telegram. Владелец
утвердил durable retries и резервную отправку обоим; reliability в ADR-002.

## Decision

Один router, одна подписка, две отдельные цели bot/chat. После durable enqueue
worker разрешает inbox; известный ID — normal(product), неразрешимый после
окна повторов — fallback(both). Решение и строки целей фиксируются одной
транзакцией. Для одного event_key не создавать повторных решений/целей.
Existing endpoint/signing secret Clipmkr сохранить, вторую подписку не создавать.

В рамках одной resolver attempt только один GET и один результат. Между попытками
до решения и разными сообщениями одного диалога — свежее чтение. После решения
routing заморожен, повтор доставки того же message UUID не вызывает новый lookup.
Цели fallback после решения не заменяются поздним normal: никакой третьей отправки.

HMAC/eligibility проверяются до очереди. Неподписанные, private/agent и invalid
payload никогда не broadcast. Ошибки 401/403/404/429/5xx, invalid/missing ID/UUID
и неизвестный positive ID сначала сохраняют pending_resolution, после последней
проверки — marked fallback. Результат API PII не сохраняется.

## Alternatives

1. Два relay: неоднозначная классификация при разных чтениях; отклонено QCSD.
2. Сразу оба без очереди: не решает Telegram outage, лишние ранние уведомления.
3. Event-time inbox в backend DTO: лучшее будущее решение для классификации,
   но требует отдельного backend change и не заменяет очередь доставки.
4. Один router + durable decision: выбран. Оба токена/общая точка отказа —
   явный trade-off. Normal одна цель, подтверждённый владельцем fallback две.

## Boundaries

Классификация — inbox в момент успешного lookup, не event-time. Unique key
подавляет известный повтор в пределах retention; новый message UUID решается
заново. В fallback обе команды видят только метку/reference/ссылку, без текста.
Внешний sendMessage не атомарен с SQLite: exactly-once не обещается.

## Confirmation

Будущие Clipmkr tests/libredesk-telegram-routing.test.mjs,
tests/libredesk-telegram-adapter.test.mjs:

- `routes only resolved own inbox`: normal 1/2, raw forged hint не влияет.
- `one lookup per resolution attempt`: fake API [1,2]/[2,1], только один read за attempt.
- `fresh resolution switches routing between messages`: разные messages одного
  UUID видят новый inbox, дубликат message — замороженное решение без lookup.
- `unsigned or nonpublic events never enqueue`: HMAC/eligibility first.
- `notifications contain only brand or fallback marker and canonical link`:
  синтетические PII/credential маркеры не попадают ни в Telegram, ни SQLite/логи.
- `queue-compatible rollback preserves pending work`: sole subscription и сохранённый volume.
- `destination failures never reroute successful work`: normal не broadcast при
  ошибке Telegram, fallback accepted A не повторяется из-за B.

ADR-002 добавляет named durability/retry/dedup tests. Тесты здесь — планируемые,
не пройденные. Исходные QCSD замечания/receipts сохраняются для перепроверки.
