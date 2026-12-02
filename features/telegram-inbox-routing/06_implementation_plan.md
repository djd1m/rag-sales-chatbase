# План реализации разделения Telegram

Inputs read: 01_requirements.md, 02_contract_evidence.md, 03_adr/001-isolate-relays-by-inbox.md, 05_architecture.md, docs/operations/sufler-support-telegram.md; pinned Libredesk и текущий Clipmkr relay.

## SPARC-GOAP goal state

Одна HTTP-доставка публичного contact сообщения делает один lookup текущего
inbox и максимум одну попытку выбранному боту. Боты/credentials продуктов
раздельные; процесс/подписка общие. Сейчас deliverable — план, код не меняется.

### TASK-1 — Runtime contract и доступ хаба (FR-1, FR-5, FR-8; ADR-001)

Зависимости: нет. Хаб сверяет backend/relay/image digest, inbox ID/UUID/website,
единственную активную Telegram-подписку и отсутствие параллельного relay.
GET conversation contract — по закреплённому коду/локальной фикстуре, без
просмотра переписки. Подготовить service API pair с read/read_all без admin/write;
проверить log level upstream без debug payload. При расхождении контракта STOP.
Done: несекретная квитанция ревизий, ID, минимальных прав, доступа и timeout.
Файлы: Clipmkr docs/operations/libredesk-telegram.md; локальный hub-runbook.

### TASK-2 — Контракты конфигурации и K1 в Clipmkr (FR-2, FR-4, FR-5; NFR-3; ADR-001)

Зависит TASK-1. Перечитать AGENTS/skill реального checkout; связать зеркальные
OpenSpec/feature артефакты с commit master-plan. До кода K1 новых env/внутренних
имён, существующий экспорт createLibredeskTelegramServer остаётся. Обязательные
inbox Clipmkr/API pair и опциональная целиком заданная тройка Суфлёра; дубли ID
и токенов запрещены. Сверить реальные bot ID/chat ID, возраст/активность ключей
сервисного агента и достаточность чтения всех назначений. Age-handoff токена
Суфлёра хабу, секреты Clipmkr сюда не переносить. Endpoint/signing secret сохранить.
Done: конфигурационные тесты, маршрутный readback и Compose diff без секретов.

### TASK-3 — Один resolver и выбор одной цели (FR-1, FR-2, FR-3, FR-4, FR-5, FR-6; NFR-1, NFR-2, NFR-3; ADR-001)

Зависит TASK-2 и K2 в Clipmkr. В ops/libredesk/telegram-adapter.mjs после HMAC
и допуска public contact добавить bounded metadata resolver, строгую проверку
UUID/ID, один lookup и один allowlist choice. Не повторять чтение перед send,
не кэшировать UUID между доставками и не fallback на сырой payload/Clipmkr.
Abort/redirect/response-limit, 4 слота с finally, фиксированный текст/ссылка.
Сохранить Telegram acceptance validation и 204 после его ошибки с safe metric.
Done: старые/новые локальные тесты и mutation controls. Web/worker не меняются.

### TASK-4 — Матрица и независимое QE (FR-1, FR-2, FR-3, FR-4, FR-5, FR-6; NFR-1, NFR-2, NFR-3; ADR-001)

Зависит TASK-3. Clipmkr tests/libredesk-telegram-adapter.test.mjs и
 tests/libredesk-telegram-routing.test.mjs реализуют восемь Confirmation ADR:
`routes only resolved own inbox`, `one lookup selects one destination per delivery`,
`fresh resolution switches routing between deliveries`, `resolver failures never notify`,
`unsigned or nonpublic events never resolve`, `notifications contain only brand and canonical link`,
`filtered rollback preserves isolation`, `destinations stay independent under timeout and load`.
Локальные HTTP API и fake Telegram: разрешение 1→Clipmkr, 2→Суфлёр, 3→никто;
поддельный raw inbox hint; partial config/дубли IDs/tokens; ID string/negative/
fraction/unsafe, UUID mismatch, 401/403/404/429/5xx/timeout/oversize/redirect.
На ОДНУ доставку fake API готовит значения [1,2]/[2,1], но счётчик lookup ровно 1.
На ДВЕ доставки разных сообщений одного UUID API меняет 1→2/2→1: два lookup,
цель меняется, в старый продукт второе сообщение не уходит. Mutation кэша должна
упасть. Ещё два мутанта — удаление inbox guard и fail-open fallback.
Сбой одного fake Telegram не переключает цель и не мешает следующему запросу
другого продукта; 1/4/5 параллельных событий, finally освобождает слоты.
Логи проверять уникальными маркерами credentials/PII. Реальных сообщений не слать.
Done: независимое ревью и актуальные K2/stage7/8 в checkout реализации, без GitHub CI.

### TASK-5 — Переход единственного router на VPS поддержки (FR-2, FR-5, FR-6, FR-7, FR-8; NFR-2, NFR-3; ADR-001)

Зависит TASK-4 и release inputs. Хаб сохраняет endpoint/secret/подписку Clipmkr,
проверяет один активный процесс/подписку и ресурсный запас. Сначала filtered
Clipmkr-only профиль, затем атомарно добавляется профиль Суфлёра и пересоздаётся
этот же процесс. Никакой второй глобальной подписки. Существующее SSRF /32
сверяется, список/защита не ослабляются. Проверить provenance/readback/health,
одна доставка → один lookup/одна цель; реальные проверки доставки отдельно
согласуются либо наблюдаются обычные обращения. До них delivery pending.
Done: оба маршрута настроены, единственная цепочка, безопасный фильтрующий откат.

### TASK-6 — Квитанции и пользовательский статус (FR-6, FR-7, FR-8; ADR-001)

Зависит TASK-5. В обоих репозиториях revisions/checks/границы доставки, OpenSpec
checkboxes по факту. В Суфлёре — runbook/статус. Secret scan, без handoff URLs,
credentials/cookies/payload. Квитанции plan/code/QE/deploy/delivery отдельно.

## Репозитории и честная граница gate

Master-plan в rag-sales-chatbase. Targets реализации в Clipmkr:
ops/libredesk/telegram-adapter.mjs, ops/libredesk/telegram.compose.yml,
tests/libredesk-telegram-adapter.test.mjs, tests/libredesk-telegram-routing.test.mjs,
docs/operations/libredesk-telegram.md. Runtime в Суфлёре не копируется.
Локальный EXPECTED_CODE_TARGETS — только документы: K2 здесь не проверяет чужой
checkout. Перед TASK-3 обязателен K1/K2 и admission на действительном Clipmkr
checkout с этими пятью targets; если scope вырос — пересчитать tier.

## Зависимости и границы

TASK-1→2→3→4→5→6. После TASK-2 тестовые фикстуры и relay можно делать параллельно;
ревью независимо. Runtime/secrets меняет только хаб. Нет event-time guarantee,
retries/дедупликации; новые внешние доставки после переноса могут видеть иной inbox.
План закрывает QCSD/OpenSpec/K2, реализация/QE/выпуск — последующие этапы.

EXPECTED_CODE_TARGETS:
- docs/operations/sufler-support-telegram.md
- docs/operations/telegram-inbox-routing-hub-runbook.md
- docs/BACKLOG.md
- openspec/changes/telegram-inbox-routing/tasks.md
