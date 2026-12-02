# ADR-001: один router и один авторитетный выбор inbox на доставку

## Status
Proposed — план, не применённое изменение. Название файла сохранено для lineage.

## Context

У глобального webhook нет inbox scope; Message.InboxID не сериализуется.
Прямая проверка raw payload.inbox_id невозможна. Два независимых relay могут
прочитать разный inbox одного диалога при переносе: 1→2 даёт оба уведомления,
2→1 — ни одного. Это реальные QCSD замечания, исправляемые архитектурно.
Источники: [контракт](../02_contract_evidence.md).

## Decision

Один router на VPS поддержки, одна активная подписка message.created, один
lookup на HTTP-доставку. В памяти сохранить разрешённые uuid/inbox_id, выбрать
одну цель из фиксированного allowlist. Цель содержит отдельные bot/chat продукта.
Не выполнять второй lookup и не рассылать в несколько целей. Существующий
endpoint и signing secret Clipmkr сохраняются. Вторую подписку не создавать.

После HMAC и допуска публичного incoming/contact выполнить GET conversation
через read-only API key/secret. Проверить совпадение канонического UUID и safe
integer inbox_id. Известный ID — одна Telegram-попытка выбранному боту; другой —
204 skip. Ошибка — 503 без отправки и без fallback. Дополнительному raw inbox_id
не доверять. Ответ API содержит лишние персональные поля: использовать только
uuid/inbox_id в памяти, не хранить и не журналировать тело.

Каждая новая HTTP-доставка снова разрешает inbox: не кэшировать принадлежность
между событиями. Выбор inbox относится к моменту lookup, а не времени создания
сообщения. Повторная внешняя доставка после переноса может попасть другому
продукту: гарантии exactly-once/event-time routing здесь нет.

## Alternatives

1. Два relay с отдельным lookup: отдельные токены/отказы, но двойная отправка или
   потеря при переносе между их чтениями. Отклонено после независимого ревью.
2. Backend webhook DTO с event-time inbox_id: лучшее будущее решение для строгой
   event-time семантики, требует форка/сборки/обновления Libredesk и нового change.
3. Прямой payload.inbox_id или эвристика по email/тексту: отсутствующий/ненадёжный контракт.
4. Один router с одной классификацией: выбран; оба токена в одном процессе и
   общий отказ. Отдельные credentials сохраняются, процессная изоляция не заявляется.

## Consequences

Не более одного lookup и одной Telegram-попытки на доставку. Повторные внешние
доставки могут дублироваться. Нет автоматических retries sender; ошибка resolver
может потерять уведомление. Метрики и операторская сверка обязательны.
Сбой Telegram конкретной цели не переключает маршрут; следующий запрос другого
продукта должен работать. Откат — фильтрующая ревизия либо отключение уведомлений.

## Confirmation

Будущие проверки в Clipmkr `tests/libredesk-telegram-adapter.test.mjs` и
`tests/libredesk-telegram-routing.test.mjs` (сейчас не выполнялись):

- `routes only resolved own inbox`: 1/2/unknown, разные bot/chat, forged raw inbox hint.
- `one lookup selects one destination per delivery`: fake API чередует 1→2 и 2→1;
  один запрос разрешает только первое значение, один lookup и максимум один send.
- `fresh resolution switches routing between deliveries`: один UUID, два разных
  сообщения, ответ API 1→2 и 2→1; lookup для каждого, выбор меняется, cache mutant падает.
- `resolver failures never notify`: timeout/401/403/404/429/5xx, JSON/UUID/ID/oversize/redirect.
- `unsigned or nonpublic events never resolve`: HMAC first, private/agent/webhook.test.
- `notifications contain only brand and canonical link`: маркеры PII/credentials не уходят.
- `filtered rollback preserves isolation`: sole subscription, no old unfiltered revision.
- `destinations stay independent under timeout and load`: сбой одной цели не переключает
  её к другому боту, следующий запрос другой цели работает; bounded 4-slot admission.

Нужны mutation controls удаления inbox guard, fail-open fallback и кэша UUID.
Квитанции code/QE/deploy/delivery фиксируются отдельно. План не заявляет их прохождение.
