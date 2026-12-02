# План реализации durable Telegram router

Inputs read: 01_requirements.md, 02_research.md, 02_contract_evidence.md, 03_adr/001-isolate-relays-by-inbox.md, 03_adr/002-durable-retry-and-dual-fallback.md, 04_domain_model.md, 05_architecture.md; owner-approved retries/dual fallback.

## Goal state

Durable enqueue до ACK. Повторы определения продукта0/1/5/15мин; normal одной
цели либо marked fallback обеим. Frozen routing, per-target retries/dedup и
восстановление после restart. План, не реализация. Нет exactly-once обещания.

### TASK-1 — Контракт и release inputs (FR-2, FR-5, FR-11, FR-12; NFR-4; ADR-001, ADR-002)

Зависимости: нет. Хаб сверяет source/backend/runtime digests, message UUID,
conversation API и inbox/bot/chat readback, одну подписку. Service read-only
API pair, два готовых bot/chat, age-handoff Суфлёра. Проверить Node22.23.x/node:sqlite,
backup API, cadence/max-age/целевой RPO, persistent volume UID и независимое наблюдение ingress/blocked/диска
с ответственным оператором. При отсутствии любого input не выпускать.
Файлы: docs/operations/libredesk-telegram.md, telegram.env.example в Clipmkr.

### TASK-2 — Schema, queue store и K1/K2 (FR-1, FR-7, FR-9, FR-10; NFR-1, NFR-2, NFR-3; ADR-002)

Зависит TASK-1. На реальном Clipmkr checkout прочитать AGENTS/skill, перенести
master-plan и проверить K1 новых модулей/экспортов/CLI/env; объявить все12targets
и пройти K2 до кода. Разработать versioned schema event/target/schema_version,
UNIQUE event key + target, COMMIT-before-204, atomic decision/frozen targets,
lease/fencing, bounded capacity/cleanup, readback WAL/FULL. Ключи/PII не писать.
Файлы: ops/libredesk/telegram-queue.mjs, telegram-queue-schema.sql.
Done: реальные temporary-file SQLite durability/duplicate/conflict/capacity тесты.

### TASK-3 — Durable ingress и routing worker (FR-1, FR-3, FR-4, FR-5, FR-6, FR-7; NFR-1, NFR-2, NFR-3; ADR-001, ADR-002)

Зависит TASK-2. В adapter HMAC/eligibility до SQLite,204 только послеcommit.
Worker1lookup/attempt,0/1/5/15мин, downtimecoalescing и atomic normal/fallback
decision+targets. Valid known доdeadline→normal, final unresolved→оба с явной
меткой. Invalid signature/envelope/private никогда не fallback. Frozen event
не меняет routing при duplicate; другое сообщение диалога решается отдельно.
Файлы: telegram-adapter.mjs, telegram-worker.mjs. Done: lookup routing/eligibility tests.

### TASK-4 — Delivery retries и операторское восстановление (FR-4, FR-7, FR-8, FR-9, FR-12; NFR-1, NFR-2, NFR-3, NFR-4; ADR-001, ADR-002)

Зависит TASK-3. Независимые target states,0/1/5/15мин/1ч/6ч max6/24ч,
retry_after, permanent errors blocked, lease recovery, config mismatch blocked.
Успех A не повторять из-за B, поздний lookup не создаёт третий маршрут.
Pre-send debit ordinal/first_attempt/deadline/min_next_due; lease не возвращает
budget. No seventh automatic после шестой ambiguous; coalescing через intervals
ADR-002 без burst. Manual retry одна audited idempotent попытка после cooldown,
обходит только auto cap/deadline, history/siblings сохраняет. Явный terminal
closed_unconfirmed освобождает active cap с audit и dedup, без ложного accepted.
Summary без PII; accepted другой цели сохранять.
Наблюдение не может зависеть лишь от этого же Telegram. Файлы: telegram-worker.mjs,
telegram-queue-replay.mjs, operations doc. Done: virtual clock/fake Telegram tests.

### TASK-5 — QE, crash, dedup и mutation (FR-1, FR-2, FR-3, FR-4, FR-5, FR-6, FR-7, FR-8, FR-9, FR-10, FR-11, FR-12; NFR-1, NFR-2, NFR-3, NFR-4; ADR-001, ADR-002)

Зависит TASK-2/3/4. Tests Clipmkr: tests/libredesk-telegram-adapter.test.mjs,
tests/libredesk-telegram-routing.test.mjs, tests/libredesk-telegram-queue.test.mjs,
tests/libredesk-telegram-recovery.test.mjs. Все named Confirmation ADR-001/002:
`routes only resolved own inbox`, `one lookup per resolution attempt`,
`fresh resolution switches routing between messages`, `unsigned or nonpublic events never enqueue`,
`notifications contain only brand or fallback marker and canonical link`,
`queue-compatible rollback preserves pending work`, `destination failures never reroute successful work`,
`ack follows durable enqueue`, `concurrent duplicate enqueue creates one event`,
`resolution retry then dual fallback freezes targets`, `fallback targets retry independently`,
`telegram retry respects provider limits`, `pending work survives restart and restore is paused`,
`completed duplicates do not reroute`, `blocked backlog never expires silently`.
Виртуальные часы для расписаний; реальные SQLite-файлы/процессы для crash/restart/
commit-failure/full disk/expired leases. Backend/Telegram полностью fake, реальные
сообщения не отправлять. Negative controls: ACK-before-COMMIT, no-unique,
retry-successful-target, early-fallback, cache-by-conversation и TTL-delete-blocked.
Каждый контролируемый mutant обязан дать assertion failure в отдельной копии.
Добавить named tests ADR-002 в tests/libredesk-telegram-recovery.test.mjs:
`sixth ambiguous crash never grants seventh auto attempt`,
`late worker coalesces retries without catchup burst`,
`manual retry and unconfirmed closure preserve audit and siblings`,
`restore reports missing post snapshot accepted ingresses`.
Fixtures: claim6→fake external success→kill before finish→restart без7 auto;
t0fail→restart7h→oneattempt+future interval/provider floor; manual after24h и
cooldown/duplicate command; full cap→audited close frees slot/no falseaccepted.
Snapshot pending A, затем accepted A+ACKed B; restoreA не содержит B и остаётся
paused до явного metadata-gap reconciliation/decision. Catchup burst и attempt
refund mutants тоже обязаны падать.
Независимые QE/fleet роли L, типы/lint/compose/build и stage7/8/9 до выкладки.

### TASK-6 — Queue-aware deployment и restore (FR-2, FR-7, FR-9, FR-10, FR-11, FR-12; NFR-2, NFR-3, NFR-4; ADR-001, ADR-002)

Зависит TASK-5 и release inputs. Хаб: secure volume/backup/UID, migrationowner,
оба профиля ready, worker paused. Сначала durable ingress на старом endpoint,
одна подписка/процесс, COMMIT/readback/restart verification. Затем unpause,
проверить drain и per-target counters. Предыдущий runtime не queue-aware:
rollback→paused compatible version, не sync-code. Accepted jobs/том не удалять.
После backup restore workerpaused до сверки неоднозначных отправок **и отсутствующих
post-snapshot jobs**. Сохранить liveDB/cutoff/cutover; проверить авторизованный
metadata source и принятые за время pause события. Нет источника — RPO/gap/
unknown count + явное решение оператора до unpause, без ложного all-ACKs-retained. Файлы:
telegram.compose.yml, operationsdoc. Done: provenance/readiness/recovery receipt.

### TASK-7 — Доставка, наблюдение и документация (FR-4, FR-8, FR-9, FR-11, FR-12; NFR-4; ADR-001, ADR-002)

Зависит TASK-6. Проверить независимый alert sink хаба и operatorrunbook:
ingress503/capacity/blocked/oldestdue, manual retryбезпересылкиaccepted.
Реальная доставка только обычным обращением владельца или отдельно согласованной
проверкой; до неё deliverypending. В обоихрепозиториях revisions/checks/status,
OpenSpeccheckboxes пофакту, secret scan. Plan/code/QE/deploy/delivery отдельно.

## Репозитории и gates

План в rag-sales-chatbase. Runtime в Clipmkr: ops/libredesk/telegram-adapter.mjs,
telegram-queue.mjs, telegram-worker.mjs, telegram-queue-schema.sql,
telegram-queue-replay.mjs, telegram.compose.yml, telegram.env.example;
4tests TASK-5 и docs/operations/libredesk-telegram.md — всего12files.
Локальные targets ниже — только документы; передкодом K1/K2/actualtargetadmission
в checkout Clipmkr. TASK1→2→3→4→5→6→7; queuefixtures можно параллельно с worker
послеschemafreeze. Никаких GitHubCI или livechanges в текущем плане.

EXPECTED_CODE_TARGETS:
- docs/operations/sufler-support-telegram.md
- docs/operations/telegram-inbox-routing-hub-runbook.md
- docs/BACKLOG.md
- openspec/changes/telegram-inbox-routing/tasks.md
