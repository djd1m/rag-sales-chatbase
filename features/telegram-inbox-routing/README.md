# План: Telegram-уведомления по inbox

Статус: **план готов, реализация не начата**. 2 декабря 2026.
Feature-ADR: **M**, этапы планирования 0/1/3/3.5/5/6.
OpenSpec change: [`telegram-inbox-routing`](../../openspec/changes/telegram-inbox-routing/proposal.md).

В проверенной версии Libredesk webhook не содержит ID inbox. Поэтому router
сначала проверяет подпись, затем один раз определяет inbox через API диалога
и выбирает одного бота. Боты и чаты продуктов отдельные; процесс и подписка общие.

```mermaid
flowchart LR
  L[Libredesk: одна подписка message.created] --> H[Проверка HMAC и типа сообщения]
  H --> A[Один GET conversation]
  A --> R{Один выбор по inbox_id}
  R -->|Clipmkr| C[Бот и чат Clipmkr]
  R -->|Суфлёр| S[Бот и чат Суфлёра]
  R -->|Неизвестный inbox или ошибка| N[Не отправлять]
```

## Порядок реализации

1. Хаб сверяет версии backend/relay, inbox ID/UUID, одну активную подписку и
   read-only API-доступ. Персональную переписку для проверки не читать.
2. Подготовить минимальные сервисные API credentials и новый bot/chat Суфлёра.
   Его профиль передать хабу age; секреты Clipmkr остаются на VPS поддержки.
3. Изменить relay в репозитории Clipmkr: один lookup, строгая проверка UUID/ID,
   allowlist целей, no-fallback/no-cache, лимиты времени/нагрузки и безопасные логи.
4. Локально проверить маршруты 1/2/unknown, ошибки API/Telegram, смену inbox,
   privacy и три отрицательных mutation control; независимое QE до выкладки.
5. Сначала выпустить фильтрующий профиль только Clipmkr, затем атомарно добавить
   Суфлёр в тот же router. Старый endpoint/signing secret сохранить. Вторую
   глобальную подписку не создавать; нефильтрующий образ при откате не возвращать.
6. Записать отдельные результаты config/deploy/delivery. Доставка подтверждается
   обычным обращением владельца либо отдельно согласованной проверкой.

## Контроль исполнения

- [Требования](01_requirements.md), [проверенный контракт](02_contract_evidence.md),
  [ADR](03_adr/001-isolate-relays-by-inbox.md), [архитектура](05_architecture.md).
- [Задачи, зависимости, файлы и проверки](06_implementation_plan.md).
- [QCSD и закрытые замечания](03.5_ideation_report.md).
- [Пошаговая инструкция хаба](../../docs/operations/telegram-inbox-routing-hub-runbook.md).
- [OpenSpec checklist реализации](../../openspec/changes/telegram-inbox-routing/tasks.md).

Проверено CLI: OpenSpec strict, stage 0/1/3/3.5/5/6, K2 completeness и
convergence closed без открытых условий. K2: 11 требований прослежены к задачам,
0 failures/0 warnings; acid naming пропущен, отдельного acid corpus нет.
Три фактических модели ревью: gpt-6.2-sol, gpt-6.2-astra, gpt-6.1-sol.

Здесь проверяется **план**. Перед кодом нужны K1/K2 на настоящем checkout
Clipmkr с его runtime targets; перед выпуском — implementation QE и квитанция
хаба. Автоматическое исполнение hooks не подтверждено; gates запускаются явно.

## Ограничения

Один router хранит оба токена и является общей точкой отказа. Гарантия выбора
одной цели действует на одну HTTP-доставку. Внешний дубль после переноса диалога
может увидеть другой inbox; exactly-once/event-time routing не обещаются.
Проверенная версия sender не повторяет ошибки lookup; нужны метрики и ручная
сверка пропусков. Строгая гарантированная доставка потребует отдельного change.
