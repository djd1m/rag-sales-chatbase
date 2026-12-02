# Требования и критерии приёмки

Статус: пересмотр плана по решению владельца. Код/выкладка ещё не выполнены.

## Контракт

Libredesk message.created содержит подписанные message UUID/conversation UUID,
но не inbox. Проверенный sender не повторяет non-2xx. Нужен durable приём на relay.
Inbox 1/2 наблюдались для Clipmkr/Суфлёра; повторный readback перед выпуском.

## Functional requirements

- FR-1: после HMAC и eligibility сохранить event_key=fixed instance/event/message UUID
  и conversation UUID в SQLite до 204. Повторный ключ — тот же event без новой
  работы; иной conversation UUID с тем же key — 409 conflict. Не хранить raw body.
- FR-2: один router/одна Telegram-подписка. Два проверенных отдельных bot/chat;
  уникальные ID маршрутов и токены. Новый runtime запускается только при готовых
  обеих целях и service API pair. Существующий endpoint/signing secret сохранить.
- FR-3: private/agent/outgoing, webhook.test/другие события и invalid payload не
  создают очередь и fallback. Неправильный HMAC — 401 до JSON/SQL/API.
- FR-4: только фиксированный product или «Новое обращение, продукт определить не
  удалось», стабильный несекретный reference и каноническая ссылка на диалог.
  Текст обращения, PII, произвольные URL и credentials не попадают в Telegram/логи/БД.
- FR-5: resolver GET conversation по подписанному UUID на fixed origin через
  read-only API key/secret (read/read_all или доказанно более узкие права), без
  admin password. Требовать matching data.uuid и positive safe-integer inbox_id.
- FR-6: lookup по расписанию 0/1/5/15 минут от первого приёма, один lookup на
  попытку. До решения не кэшировать принадлежность между попытками/разными
  сообщениями. Known inbox до deadline → normal одна цель; итоговая ошибка/
  неизвестный ID → fallback две цели. После downtime не burst старых попыток:
  одна финальная проверка после deadline. Никакого раннего broadcast.
- FR-7: durable decision normal/fallback и destination rows создаются атомарно.
  Решение и bot ID/chat ID целей замораживаются. Повтор события не переопределяет
  inbox и не повторяет accepted. Другое сообщение того же диалога решается заново.
- FR-8: Telegram retries независимы по target: 0/1/5/15 минут/1ч/6ч, максимум
  6 автоматических попыток за 24ч; pre-send claim списывает ordinal и хранит
  first_attempt/deadline/not_before. Lease expiry не возвращает budget; ordinal
  intervals1/4/10/45/300мин исключают overdue burst (ADR-002). 429 — lower bound. Permanent
  400/401/403 либо исчерпание → blocked, сохранить для ручной сверки. Один успешный
  target не повторять из-за другого. Manual retry blocked-строки: одна audited idempotent попытка после cooldown,
  даже после auto deadline; не сбрасывать auto history, без reroute.
- FR-9: очередь/attempts/next_due и leases переживают restart. При config mismatch
  с frozen bot/chat — blocked без отправки в новую цель. Pending/blocked не
  удаляются по TTL. Явное audited closed_unconfirmed освобождает capacity без
  ложного accepted; siblings/dedup сохраняются. Terminal tombstones30суток;
  дубли старше retention могут снова восприниматься новыми.
- FR-10: SQLite на постоянном томе с versioned schema, WAL/synchronous=FULL;
  ingress 204 только после COMMIT. Queue/db failure или capacity → 503 + внешнее
  наблюдение, без ложного ACK. Лимит активных событий 10 000, warning с 80%,
  critical с 90% и на любой enqueue failure. Это граница, не гарантия upstream retry.
- FR-11: выпуск хабом на VPS поддержки с двумя готовыми целями и paused worker.
  Backup/restore репетировать; cadence/max-age/целевой RPO задать до выпуска,
  фактический gap/RPO фиксировать при инциденте; после restore worker paused до сверки неоднозначных
  доставок **и отсутствующих post-snapshot событий**. Сохранить liveDB/cutoff,
  проверить metadata source; нет источника — явный RPO/gap и решение оператора. Откат только queue-compatible, том/очередь не удалять. Не возвращать
  старый синхронный/unfiltered relay при наличии принятых задач.
- FR-12: секреты Clipmkr остаются на VPS поддержки, профиль Суфлёра передаётся age.
  Не менять inbox/права операторов/переписку. Наблюдение ingress failures/blocked/
  oldest pending и runbook ручного retry обязательны; отказ очереди/Telegram
  виден через независимое наблюдение хаба, не только через ту же цепочку.

## Non-functional requirements

- NFR-1: HMAC-SHA256/constant-time до JSON; inbound/API bodies ≤1 MiB;
  enqueue timeout ≤2с в HTTP-бюджете 5с. Worker lookup 1.5с/Telegram 2с,
  HTTPS без redirect, SQL-транзакция не удерживается во время HTTP.
- NFR-2: ≤4 конкурентных ingress/worker operations, один владелец schema migration;
  транзакционные lease claim с attempt/fencing version. Router read_only,
  выделенный RW data volume, nonroot, cap_drop ALL. Начальный бюджет 128 MiB/
  0.25 CPU/pids64 проверяется на хабе; health отдельно от queue readiness.
- NFR-3: SQLite/schema/WAL/SHM/backup закрыты для UID сервиса: каталог 0700, файлы
  0600, umask077. Токены только private env, не SQLite. Реальные тесты используют
  временную БД и fake API/Telegram, включая crash/restart и failure injection.
- NFR-4: применение не заявляет гарантии до durable enqueue, при потере диска/VPS,
  permanent Telegram failure или timeout ambiguity. Exactly-once невозможно
  гарантировать локальным unique: внешний успех перед crash может дублироваться.

## Release inputs

Нужны bot/chat обоих продуктов, service API pair, Node/SQLite capability и том,
доступ/мониторинг хаба. Тестовые сообщения в реальные чаты текущим планом не
разрешены. Доставка подтверждается отдельно согласованным событием либо обычным
обращением владельца. Текущий deliverable — новый план, не runtime изменение.
