# План хаба: durable Telegram-уведомления

Статус: **план, не внедрено**. [Master feature-ADR](../../features/telegram-inbox-routing/README.md).
Владелец одобрил очередь, повторы и marked fallback обоим ботам. Код в Clipmkr,
секреты/том/worker на VPS поддержки; приложение Суфлёра не меняется.

## До реализации

1. Подтвердить сервер/AGENTS/runtime/source/Node digests и единственную подписку;
   message UUID и conversation API по source/локальным fixtures, без переписки.
2. Подготовить обе цели: проверить inbox ID/UUID, bot ID/chat ID, service API pair
   read/read_all без admin/write. Профиль Суфлёра передать хабу age (recipient/SHA/
   target/expiry); секреты Clipmkr на VPS Суфлёра не переносить.
3. Проверить node:sqlite/backup API на закреплённом образе. Выделить /data volume,
   UID nonroot владеет каталогом0700/DB/WAL/SHM0600. Прочий FS read_only.
4. Определить независимый monitor/alert sink хаба и ответственного оператора.
   Нельзя полагаться на эту же queue/Telegram для ошибок queue/Telegram.
5. В реальном checkout Clipmkr оформить полный12file target plan, K1/K2 и
   schema admission. Здесь только документационный K2. Tier L/QE/fleet обязательны.

## Реализация и проверки

- Подпись/eligibility → minimal SQLite event/unique → COMMIT →204.
- Worker lookup0/1/5/15мин; normal одной цели либо final marked fallback двум.
- Decision+targets атомарны/frozen; duplicate не reroute. Не хранить raw/PII/tokens.
- Target retry0/1/5/15мин/1ч/6ч max6/24ч, retry_after, permanent/exhausted blocked.
- Claim до HTTP списывает ordinal и хранит first/deadline/min_next_due. Lease не
  возвращает budget; шестая ambiguous после crash не даёт седьмой automatic.
  Overdue slots не burst: одна due attempt, следующая после ordinal interval и
  provider floor. Manual blocked retry — одна audited/idempotent попытка после
  cooldown, auto history и accepted siblings сохраняются. Явный closed_unconfirmed
  освобождает cap без false accepted, сохраняет audit/dedup. Нет TTL-close blocked.
- Real temporary SQLite/process tests: COMMIT/ACK crash boundaries, disk full,
  duplicates/conflicts/leases, backup с WAL и paused restore. До выпуска установить cadence/max-age/целевой
   RPO, при инциденте фиксировать фактическое окно потери. Fake APIs/Telegram
  и virtual clock; реальных тестовых сообщений не слать.
- Mutation controls: ACK-before-COMMIT, no-unique, retry-successful-target,
  early-fallback, cache-by-conversation, TTL-delete-blocked. Каждый ломает assertion.
- `npm run test:support-telegram`, types/lint/build/compose и независимый QE/fleet.

## Queue-aware cutover

1. Готовы обе цели/API/volume/monitoring; сохранить закрытые config и старый
   endpoint/signing secret. Существующую webhook-подписку не дублировать.
2. Развернуть новый durable ingress с **paused worker** на старом endpoint.
   Новые события уже должны COMMIT-иться в persistent volume перед ACK.
   Старый sync/unfiltered процесс не работает параллельно.
3. Проверить queue schema/WAL/FULL readback, file permissions, COMMIT/restart,
   readiness, независимые alerts, backup/restore на отдельном временном volume.
4. Unpause worker; проверить due/drain/accepted/blocked и причины безpayload.
   Health не доказывает delivery. Ошибка resolver временно остаётся в очереди;
   после финального неуспеха обе цели получают marked fallback с reference/link.
5. Реальная доставка подтверждается обычным обращением владельца либо отдельно
   согласованным событием. До этого release enabled / delivery pending.
   Проверять нормальный продукт, marked fallback и не-повтор successful target
   первоначально локальными фикстурами, без создания реальных обращений.

## Мониторинг и ручная работа

Активный backlog cap10000, warning80%,critical90%; enqueue failures, blocked,
oldestdue и diskfree отображаются независимо от relayTelegram. На критической
ошибке уведомление не помечать успешным. Оператор сверяет очередь Libredesk и
relay, запускает targeted manualretry в той же строке. Пример команды определяется
в TASK-4 после K1; нельзя придумывать несуществующую production-команду.
Accepted/tombstones хранить30суток; pending/blocked сохранять до явного решения.
ДоCOMMIT sender не гарантирует доставку, а timeoutsendMessage может дать дубль.
Стабильный reference помогает распознать повтор, но не делает exactly-once.

## Pause, rollback, restore

При ошибке pause worker, оставить durable ingress/том и наблюдение. Исправить
credentials/config либо queue-compatible код, затем targeted retry/unpause.
Не возвращать sync/unfiltered версию, не удалять DB и не reroute accepted.
Restore только согласованным SQLite backup с WAL; восстановленный workerpaused
до сверки внешних успехов **и полностью отсутствующих ACKed events** после cutoff.
Сохранить более новую live DB, если доступна, и cutover boundary. Reconcile
metadata identities за backup→cutover и принятые за время pause ingresses только
из авторизованного источника, если такой есть. Если нет — явно записать RPO/gap/
unknown count как pending/unrecoverable и решение оператора до unpause, не обещать
восстановить все ACK. Fixture pendingA в backup→acceptedA+ACKedB→restore безB.
Том восстановления
отдельный до принятия; не затирать живую очередь. Квитанции plan/code/QE/deploy/
delivery отдельно, без секретов, S3 URL, credentials, cookies или переписки.
