# Архитектура durable Telegram router

## Ownership

Код/том/worker на VPS поддержки в Clipmkr. Суфлёр хранит master-plan и профиль
нового бота. Один процесс/одна Telegram-подписка. Оба токена в private env,
read-only API pair отдельно, admin password не runtime credential.

## Ingress

HMAC raw body + limit1MiB → JSON/eligibility/UUID validation → SQLite BEGIN
IMMEDIATE/unique event insert → COMMIT →204. Дубликат с тем же minimal identity
даёт204 после чтения существующей строки. Conflict conversation UUID→409,
invalid envelope→400, подпись→401, oversize→413. Игнорируемые события→204 без SQL.
SQLite error/full/capacity →503, safe counter и readiness failure. Upstream
не повторяет non-2xx: до COMMIT это реальная граница возможной потери уведомления.

## Store

SQLite отдельного relay: event, destination_delivery, schema_version. Схема и
invariants в DDD/ADR-002. RW volume только /data, сам container read_only.
Поддержку node:sqlite проверяют на закреплённом Node22.23.x до кода/выпуска;
если не поддерживается, пересмотреть dependency/image через ADR, не импровизировать.
WAL/synchronous=FULL считываются обратно. В schema startup/migrations только
один writer, backward-compatible schema до безопасного rollback baseline.

Права UID сервиса, /data0700 и DB/WAL/SHM0600. Не монтировать root0600 так,
чтобы nonroot не мог читать/писать. Ни tokens, ни raw payload/API body в SQLite.
Backup — SQLite backup API/согласованный snapshot, не просто копия DB без WAL.
До выпуска задать cadence/max-age/целевой RPO; при restore записать фактический gap/RPO.

## Resolver worker

Взять due event транзакционным lease claim с версией. Не держать SQL tx на HTTP.
GET fixed origin по conversation UUID, Basic key:secret, timeout1.5с/limit1MiB/
redirect:error. Known validated ID/uuid→normal decision и target в одном COMMIT.
Иначе next_due по0/1/5/15мин; после downtime одна финальная проверка. Последняя
ошибка/unknown ID→fallback decision+две targets атомарно. Нет раннего broadcast.
Решение необратимо без отдельной операторской процедуры; late success не reroute.

## Delivery worker

Взять отдельный target lease. Snapshot bot ID/chat ID сравнить с актуальным
профилем; mismatch→blocked, токен в SQLite не писать. Сформировать fixed normal
или fallback текст/reference/link. Одна попытка в Telegram≤2с; ok/message_id/chat/
text validation→accepted COMMIT. Claim до HTTP списывает ordinal, сохраняет attempted_at,
first_attempt/deadline/min_next_due; lease не возвращает budget, после шестой
неоднозначной попытки нет седьмой automatic. Непроверенный ответ/timeout/network/5xx→retry_wait.
429 уважает retry_after. Permanent400/401/403→blocked. Расписание0/1/5/15мин/1ч/6ч,
макс6 попыток и24ч; истекшее окно→blocked без удаления. Accepted A никогда не
переотправляется из-за B. Lease/version сравнивается при finish, expired inflight
восстанавливается; crash после внешнего успеха до finish может создать дубль.
При recovery overdue slots не проигрывать burst: one due attempt с новым будущим
min_next_due=max(first+S[k+1],attempted_at+I[k]), далее max provider floor; offsets/
интервалы и индексы заданы ADR-002. Deadline/6 ordinal не сбрасываются.
Manual retry blocked — одна audited idempotent попытка после provider cooldown,
не сбрасывает auto history и accepted siblings. Явный closed_unconfirmed терминален,
не является accepted, сохраняет audit/dedup и освобождает active capacity.

## Backpressure, monitoring and retention

Не более4 параллельных операций, bounded HTTP/SQL timeouts. Event capacity10000,
warning80%,critical90%; enqueue failure, blocked и overdue oldest pending видны
хабу независимо от queue/Telegram. Конкретный monitor/log alert sink и ответственный
оператор — обязательные release inputs, отсутствие наблюдения блокирует выпуск.
Подробный liveness не считается доказательством delivery/readiness.
Terminal events/dedup tombstones сохраняются30суток после всех accepted/
closed_unconfirmed targets;
pending/blocked не TTL-delete. Очистка батчами, метрики объёма/диска. Нельзя на
disk pressure стирать активные jobs или пересоздавать том. После restore worker
paused до сверки. Старый backup может забыть accepted и **весь ACKed event B**
после cutoff. Сохранить более новую live DB/cutover, сверить metadata identities
за gap, включая входящие за время pause. Источник отсутствует — явный RPO/gap/
unknown count + решение оператора, не заявление восстановления всех ACK.

## Configuration and cutover

Существующий endpoint/signing secret сохранить. Обязательны обе готовые цели;
проверить ID/UUID/bot/chat readback и уникальность IDs/tokens. Предлагаемые поля:
LIBREDESK_TELEGRAM_INBOX_ID, LIBREDESK_RESOLVER_API_KEY/SECRET,
SUFLER_SUPPORT_INBOX_ID, SUFLER_TELEGRAM_BOT_TOKEN/SUPPORT_CHAT_ID,
LIBREDESK_TELEGRAM_QUEUE_PATH, LIBREDESK_TELEGRAM_WORKER_PAUSED. K1 на checkout Clipmkr.
Токены Clipmkr сюда не переносить; профиль Суфлёра передать хабу age.

Сначала поднять queue-aware код с paused worker и durable ingress на старом
endpoint (ровно один consumer), проверить SQLite/commit/restart/config/backup.
Новые события уже durable, но ещё не отправляются. Затем unpause worker после
матрицы проверок; убедиться, что ожидающие jobs обрабатываются. Replay не меняет
замороженные bot/chat. При проблеме pause worker, сохранить durable ingress/том,
исправить config/retry вручную. Rollback только queue-compatible; при его отсутствии
держать paused, не возвращать sync/unfiltered код и не удалять принятую очередь.
Выпуск/доставка отмечаются отдельно; тестовые сообщения без согласования не слать.
