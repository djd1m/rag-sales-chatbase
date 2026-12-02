## Context

Message.InboxID json:"-" отсутствует в webhook. GET conversations/{uuid}
даёт data.uuid/inbox_id, нужен read-only service API pair. Два независимых relay
могли бы прочитать разные inbox одного диалога при переносе и отправить обоим.
Контракт и pinned source: features/telegram-inbox-routing/02_contract_evidence.md.

## Goals / Non-Goals

Одна HTTP-доставка → один lookup текущего inbox → максимум одна выбранная цель.
Нет гарантии по времени создания события, дедупликации, повторов или exactly-once.
Код приложения Суфлёра и backend Libredesk не меняются.

## Decisions

ADR-001: один router, одна активная Telegram-подписка. Отдельные bot/chat
credentials; существующий endpoint/signing secret Clipmkr сохраняются.
Алгоритм: HMAC → public contact event → один lookup → UUID/ID validation →
одна allowlist цель или skip. Ошибка lookup → 503, ноль sends, без fallback/cache.
Следующая доставка того же UUID делает новое чтение. Восемь named Confirmations
ADR связаны с TASK-4 и разделом 3 tasks.md.

## Risks / Trade-offs

Общий процесс хранит оба токена: увеличенный blast radius и общая точка отказа.
Одно чтение исключает гонку двух независимых relay в пределах одной доставки.
Внешний повтор после переноса может попасть другому inbox: event-time binding
и exactly-once не входят в контракт. Sender не повторяет non-2xx, поэтому нужны
метрики отказов и ручная сверка очереди Libredesk, возможны потери уведомлений.
204/healthy не доказывают доставку Telegram. Требуется проверка runtime contract.

## Migration Plan

Хаб проверяет ID/UUID, source/runtime digests, service API pair и ровно одну
активную Telegram-подписку. Сначала filtered Clipmkr-only config, затем атомарно
добавить профиль Суфлёра и пересоздать этот же процесс. Вторую подписку/relay
не создавать. Откат — убрать профиль Суфлёра или вернуть фильтрующую ревизию;
при её отсутствии отключить Telegram, а не восстановить unfiltered runtime.

## Open Questions

Release inputs: новый bot token/chat ID, service API pair, ресурсный запас
и выполнение на хабе/VPS поддержки. До их проверки выкладка не начинается.
