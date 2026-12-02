# План: надёжные Telegram-уведомления поддержки

Статус: **план обновлён и проверен, реализация не начата**. Feature-ADR **L**.
OpenSpec change [`telegram-inbox-routing`](../../openspec/changes/telegram-inbox-routing/proposal.md).

Владелец одобрил повторы и резервную отправку обоим ботам, чтобы временная ошибка
определения inbox не приводила к молчаливому пропуску уведомления.

```mermaid
flowchart LR
  W[Подписанный webhook] --> Q[Сохранить событие на диске]
  Q --> A[204 после COMMIT]
  Q --> R[Определить inbox: сразу / 1 / 5 / 15 минут]
  R -->|Продукт определён| N[Уведомить своего бота]
  R -->|Не удалось определить| F[Помеченное уведомление обоим ботам]
  N --> D[Состояние и повторы каждой отправки]
  F --> D
  D --> B[Ошибки остаются видимыми до решения]
```

Очередь переживает рестарт; duplicate message UUID не создаёт новую работу.
Если один из двух ботов уже принял fallback, повторяется только неудачная цель.
Telegram получает метку/reference/ссылку, без текста обращения и данных клиента.

## Порядок

1. Хаб сверяет runtime/API/message identity и готовит оба bot/chat, service API
   pair, persistent SQLite volume и независимое наблюдение.
2. Реализация в Clipmkr: очередь/unique/COMMIT-before-ACK и замороженное решение.
3. Resolver по0/1/5/15мин; final unresolved → marked fallback двум.
4. Независимые Telegram retries, blocked/manual recovery без удаления pending.
5. Локальные clock/SQLite/crash/dedup/negative-control тесты, независимое QE/fleet.
6. Queue-aware cutover с paused worker, readback/backup/restart, затем unpause.
7. Отдельная квитанция реальной доставки и операторская сверка неоднозначных sends.

## Документы

[Требования](01_requirements.md), [источники](02_research.md),
[ADR маршрутизации](03_adr/001-isolate-relays-by-inbox.md),
[ADR очереди и fallback](03_adr/002-durable-retry-and-dual-fallback.md),
[модель состояний](04_domain_model.md), [архитектура](05_architecture.md),
[план задач](06_implementation_plan.md), [QCSD](03.5_ideation_report.md),
[runbook хаба](../../docs/operations/telegram-inbox-routing-hub-runbook.md),
[OpenSpec checklist](../../openspec/changes/telegram-inbox-routing/tasks.md).

## Границы

Exactly-once Telegram не обещается: timeout/crash после внешнего успеха может
дать дубль. До durable enqueue/при потере диска webhook-доставка не гарантируется.
Permanent Telegram failure остаётся blocked и виден оператору. Нужны очередь,
backup/restore и независимый monitoring, а не только попытка отправить в два бота.
Один router хранит оба токена и является общей точкой отказа.


Проверки: OpenSpec strict, stage0/1/2/3/3.5/4/5/6, K2 completeness:
16 требований/2ADR прослежены,0failures/0warnings; отдельного acid corpus нет,
поэтому acid-naming check пропущен. Independent convergence closed без открытых
условий. Предыдущий Tier M расширен до L из-за persistent state/worker recovery.
Код/Telegram/runtime не менялись. K1/K2 для12реальных targets Clipmkr, QE/fleet
и доставка должны подтверждаться на этапе реализации, а не этим документационным gate.
