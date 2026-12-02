# Research: надёжность уведомлений

## Проверенный исходный контракт

[Сверка Libredesk/Clipmkr](02_contract_evidence.md): глобальное message.created,
подписанные payload.uuid и conversation_uuid; inbox отсутствует. Sender в
проверенной версии не повторяет non-2xx. Нельзя полагаться на него для retry.
Runtime revision и API contract сверяются на хабе до кода/выпуска.

## Новый вывод

Надёжность после приёма требует локального durable enqueue **до** HTTP 204.
Для VPS подходит отдельная SQLite БД relay на постоянном томе: не трогать
таблицы Libredesk и не добавлять второй сервер БД. Предлагается node:sqlite
на проверенном закреплённом Node 22.23.x; runtime должен доказать поддержку
и restart/power-loss semantics до принятия решения о пакете/образе.
Источники: [Node 22 SQLite](https://nodejs.org/docs/latest-v22.x/api/sqlite.html),
[официальная документация исходника Node 22.23](https://github.com/nodejs/node/blob/v22.23.0/doc/api/sqlite.md).
Если текущий relay image не подходит, образ обновляется отдельно после тестов,
не добавляется незакреплённая npm-зависимость в ходе выкладки.

SQLite WAL + synchronous=FULL — проектное решение, которое нужно проверить
readback PRAGMA и реальными crash/restart тестами на диске тома. Это не защищает
от потери VPS/диска; нужны отдельные backup/restore. [PRAGMA synchronous](https://www.sqlite.org/pragma.html#pragma_synchronous),
[WAL](https://www.sqlite.org/wal.html). Секреты и тела сообщений в БД не хранить.

Telegram sendMessage не даёт нашему приложению транзакции с локальным COMMIT.
После timeout или crash между внешним успехом и записью результата дубль возможен;
локальная дедупликация не является exactly-once. 429 может содержать retry_after,
который нельзя обходить более ранним повтором. [Telegram API response parameters](https://core.telegram.org/bots/api#responseparameters).
Проверка принятия — ok, message_id, ожидаемые chat/text; она не доказывает прочтение.

## Границы

После durable enqueue сохраняем работу до результата/видимой ручной сверки.
До enqueue (потеря сети, неверная подпись, диск заполнен) сообщение существует
в Libredesk, но гарантировать webhook-доставку нельзя без изменения отправителя.
Мониторинг ошибок ingress не должен зависеть только от этой же очереди/Telegram.
