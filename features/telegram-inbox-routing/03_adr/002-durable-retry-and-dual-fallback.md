# ADR-002: durable queue, ограниченные повторы и fallback обоим ботам

## Status
Proposed. Владелец одобрил пересмотр плана: сначала повторы, затем оба бота.

## Decision

После HMAC, eligibility и UUID validation записать минимальное событие в SQLite
до 204. UNIQUE event_key подавляет повторный enqueue. Хранить БД на постоянном
томе, WAL/synchronous=FULL, versioned schema. Без raw сообщения и credentials.

Worker делает lookup сразу, затем через 1, 5 и 15 минут от first_received_at.
Это четыре scheduled attempts; если процесс был выключен, не проигрывать все
пропущенные интервалы подряд: после 15 минут — одна финальная проверка и решение.
При valid known inbox атомарно зафиксировать normal(product). Если финальная
проверка не определяет продукт (ошибка/неизвестный ID), атомарно записать fallback
с двумя destination rows. Первые три ошибки не отправляют ничего, event сохранён.

Fallback текст: «Новое обращение, продукт определить не удалось» и каноническая
ссылка на conversation. Normal содержит продукт и такую же ссылку. Добавить
короткий стабильный reference сообщения для узнавания повторов; без тела/PII.
Fallback не применяется к неверной подписи, private/agent или invalid envelope.
Пустой/неполный config двух целей запрещает включение нового queue-runtime.

Telegram retries отдельны для каждой цели: интервалы от первой попытки 0, 1, 5,
15 минут, 1 и 6 часов; максимум 6 автоматических попыток и окно 24 часа.
429 retry_after задаёт нижнюю границу следующей попытки; если она за окном,
blocked без преждевременной отправки. 400/401/403 — blocked сразу и операторский
сигнал; timeout/5xx/network/неясный ответ — retry_wait, возможен внешний дубль.
По исчерпании — blocked, запись сохраняется до ручного retry/подтверждения.
Ручной retry использует тот же event/target и не сбрасывает accepted других целей.

## Уточнения после независимого ревью

Automatic attempt budget списывается **до HTTP** в claim-транзакции: ordinal,
attempted_at, first_attempt_at/deadline и min_next_due сохраняются. Истёкший lease
никогда не возвращает попытку. После шестой неоднозначной попытки crash/restart
оставляет blocked, седьмой автоматической отправки нет.

Номинальные offsets S=[0,1,5,15,60,360]мин, минимальные интервалы между ordinal
I=[1,4,10,45,300]мин. При claim попытки k (1..5) сохранить
min_next_due=max(first_attempt_at+S[k+1], attempted_at+I[k]). Индексация здесь
человеческая: S[1]=0, I[1]=1. 429 дополнительно повышает provider_not_before;
next_due=max(min_next_due,provider_not_before). Только next_due<deadline разрешает
следующую попытку. После downtime выполняется одна due попытка, она резервирует
новый будущий min_next_due; проигрывания всех прошлых slots подряд нет. Если
восстановление уже после deadline — blocked без HTTP. Обработка lease recovery
использует сохранённые ordinal/not_before, а не новый first_attempt_at.

Manual retry blocked-цели — **одна** отдельно аудированная попытка после текущего
provider_not_before, даже если automatic deadline истёк. Сохранить историю auto,
unique manual request ID, actor/time, факт списания до HTTP; повтор той же команды
не даёт вторую попытку. После неуспеха снова blocked, без новой auto-серии.
Accepted siblings не меняются. Токены/PII и свободный текст причины не журналировать.

Для невосстановимого/устаревшего blocked оператор может явно выполнить
closed_unconfirmed с actor/time/reason-code. Это terminal **не accepted**, без
утверждения доставки. Сохраняет event key, targets, attempts и accepted siblings,
освобождает active-capacity. Tombstone хранить30суток после terminal disposition;
автоматического TTL-close blocked нет, повтор webhook в этом окне не шлёт заново.

Резервная копия восстанавливает только COMMIT, включённые в её snapshot. До
restore зафиксировать cutoff/cutover и сохранить более новую live DB, если доступна.
Worker paused до сравнения included A / post-snapshot B и неоднозначных accepted.
Недостающие event identities восстанавливать только из авторизованного источника
метаданных, если он существует. Источник нельзя предполагать или заменять чтением
переписки. При его отсутствии записать RPO/окно/unknown count как pending либо
unrecoverable и явное решение оператора до unpause. Не заявлять, что все прежние
ACK автоматически сохранены старым backup. Отдельно проверять очередь событий,
принятых в новом live DB за время сверки; paused worker не означает paused ingress.

## Alternatives

1. Сразу оба без очереди: проще, но недоступный Telegram снова теряет уведомление.
2. Только retry от Libredesk: проверенный sender не повторяет non-2xx.
3. Redis-only/in-memory: без доказанного отдельного persistence/recovery ACK
   не обеспечивает выбранную локальную модель. Дополнительный сервер здесь не нужен.
4. Очередь в таблицах Libredesk: связывает relay с продуктовой БД и лишними правами.

## Limits

Нет гарантии поступления до COMMIT или при потере диска/VPS. Нет exactly-once
sendMessage: timeout/crash после внешнего успеха может дать дубль. SQLite unique
и target states предотвращают известные локальные повторы, не доказывают внешнее
отсутствие дублей. Backup/restore может переотправить accepted после старого снимка:
восстановленный worker запускается paused до операторской сверки.

## Confirmation

Будущие Clipmkr tests/libredesk-telegram-queue.test.mjs,
tests/libredesk-telegram-recovery.test.mjs и tests/libredesk-telegram-routing.test.mjs:

- `ack follows durable enqueue`: диск/COMMIT failure не даёт 204; restart до/после ACK.
- `concurrent duplicate enqueue creates one event`: unique event и conflict UUID.
- `resolution retry then dual fallback freezes targets`: виртуальные часы 0/1/5/15,
  known inbox до deadline отменяет fallback, downtime coalesces final check.
- `fallback targets retry independently`: success A + failure B не повторяет A,
  crash/restart сохраняет состояние и попытки.
- `telegram retry respects provider limits`: retry_after, 400/403, timeouts, deadline.
- `pending work survives restart and restore is paused`: реальная временная SQLite,
  crash boundaries/expired lease; backup с WAL через штатный backup API.
- `completed duplicates do not reroute`: повтор после решения не lookup и не send;
  другое сообщение того же UUID делает новое разрешение.
- `blocked backlog never expires silently`: pressure/full disk/readiness/retain,
  ручной retry той же цели; cleanup только terminal accepted/closed_unconfirmed + tombstone старше30суток.

Mutation controls: ACK до COMMIT, отключённый unique, retry обеих целей вместо
failed-only, fallback до deadline и удаление blocked по TTL должны ломать тесты.


Дополнительные будущие Confirmation в tests/libredesk-telegram-recovery.test.mjs:

- `sixth ambiguous crash never grants seventh auto attempt`: pre-send debit,
  expired lease и deadline не сбрасываются после restart.
- `late worker coalesces retries without catchup burst`: t0 failure → restart7h,
  одна попытка, следующая не раньше её ordinal interval/provider floor; burst mutant падает.
- `manual retry and unconfirmed closure preserve audit and siblings`: expired
  auto budget не делает manual no-op, cooldown обязателен, command ID idempotent;
  audited close освобождает capacity, не ставит accepted, сохраняет dedup.
- `restore reports missing post snapshot accepted ingresses`: snapshot с pending A,
  затем accepted A и ACKed B; restore не находит B, остаётся paused до RPO/gap
  reconciliation/явного решения, live DB и новые ingresses не теряются молча.
