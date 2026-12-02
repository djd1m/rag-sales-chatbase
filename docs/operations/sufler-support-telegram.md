# Отдельные Telegram-уведомления поддержки Суфлёра

Статус 2 декабря 2026: ожидается создание отдельного бота владельцем через
@BotFather. Закрытый шаблон `.secrets/support-telegram.env` создан на VPS,
права `0600`; поля соответствуют адаптеру Clipmkr:

```dotenv
TELEGRAM_BOT_TOKEN=
TELEGRAM_SUPPORT_CHAT_ID=
```

Владелец создаёт бота командой `/newbot`, сохраняет токен в файл и добавляет
бота в закрытую группу операторов. Числовой chat ID можно заполнить сразу;
если неизвестен, после подключения проверять метаданные только этого нового
бота. Токен не передавать в чат или Git. Telegram-бот Clipmkr не переиспользуется.

## Обновлённый план подключения

Один router/одна подписка, durable SQLite enqueue перед204, дедупликация по
message UUID. Resolver повторяется сразу и через1/5/15мин. Known inbox получает
нормальное уведомление своим ботом; final unresolved — обоим ботам с пометкой
«Новое обращение, продукт определить не удалось», reference и ссылкой.
Никакого текста обращения/PII в Telegram. У каждой цели независимое состояние,
поэтому успех одного бота не повторяется из-за сбоя второго. Очередь переживает
рестарт, blocked сохраняется для ручного восстановления; внешний exactly-once
не обещается. Ошибки до durable COMMIT требуют независимого наблюдения хаба.

[Feature-ADR/OpenSpec план](../../features/telegram-inbox-routing/README.md) и
[инструкция хаба](telegram-inbox-routing-hub-runbook.md). Runtime пока не изменён.
Реализация требует K1/K2 в checkout Clipmkr, SQLite/crash/dedup tests, QE/fleet,
готовых bot/chat/API credentials и queue-aware cutover с paused worker.
