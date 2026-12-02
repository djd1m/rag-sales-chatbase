# Архитектура и границы исполнения

## Где изменяется код

**Clipmkr / VPS поддержки** — один router-код и единственный процесс/подписка
Telegram, конфигурация двух целей и сервисного resolver. **Суфлёр / 78.17.53.233** —
OpenSpec/ADR, профиль нового бота, age-handoff и квитанция. Пароли Admin и токен
Clipmkr между VPS не переносить. Web/worker Суфлёра не меняются.

ID 1/2 — наблюдавшиеся, не универсальные константы. Перед выпуском хаб проверяет
name/website/UUID обоих inbox и действующие bot/chat. Уникальность inbox IDs и
bot tokens проверяется в конфиге; соответствие реального bot ID/чата — release gate.
Оба токена находятся в одном процессе: общий отказ и увеличенный blast radius
явно зафиксированы. Read-only API pair остаётся на VPS поддержки.

## Обработка одной доставки

1. GET healthz — только живость процесса. Остальные непредусмотренные пути — 404.
2. POST /libredesk: header shape, лимит 1 MiB, constant-time HMAC сырых байтов
   до JSON parse или API. Невалидная подпись — 401, malformed тело — 400/413.
3. webhook.test и не-message.created → 204 без lookup. Поля incoming/contact,
   private=false и допустимый conversation_uuid обязательны до resolver.
4. Admission максимум 4 обработчика, превышение → 503 без очереди; слот в finally.
5. Ровно один GET `https://support.clipmkr.ru/api/v1/conversations/{uuid}` с
   Basic key:secret, timeout 1500 мс, redirect:error, response limit 1 MiB.
   Ответ 200 JSON обязан иметь data.uuid, равный UUID из подписанного события
   (канонический lower-case), и data.inbox_id — положительный safe integer.
6. Сохранить результат в переменную этой доставки, выбрать ровно одну цель
   allowlist. Неизвестный ID → 204 skip. Любая ошибка lookup → 503, ноль отправок,
   без raw inbox fallback, второго lookup или broadcast.
7. Одна попытка выбранному Telegram, timeout 2000 мс, redirect:error. Текст —
   фиксированный brand и каноническая ссылка на диалог. Telegram response проверяет
   ok/message_id/chat.id/точный text до delivered. Сохранить прежнее поведение:
   даже при Telegram failure webhook возвращает 204, ошибка явно учитывается.
   Сбой цели не переключает маршрут; следующий запрос другой цели независим.

Отдельная HTTP-доставка того же события снова делает lookup. Между доставками
не кэшировать принадлежность UUID: перенос/изменение inbox учитывается свежим
чтением. Даже если API поменяется во время обработки, на одну доставку есть только
один результат и одна цель. Event-time classification и exactly-once не обещаются.
Старые внешние дубли после переноса могут прийти разным продуктам; это явно вне
гарантии «одна доставка → одна цель». Для строгой event-time семантики нужен DTO change.

## Конфигурация router

Существующие TELEGRAM_BOT_TOKEN/TELEGRAM_SUPPORT_CHAT_ID остаются целью Clipmkr,
LIBREDESK_TELEGRAM_WEBHOOK_SECRET сохраняет единственную текущую подписку.
Предлагаемые новые поля: LIBREDESK_TELEGRAM_INBOX_ID (Clipmkr),
LIBREDESK_RESOLVER_API_KEY, LIBREDESK_RESOLVER_API_SECRET;
опциональная **целиком заданная** тройка SUFLER_SUPPORT_INBOX_ID,
SUFLER_TELEGRAM_BOT_TOKEN, SUFLER_TELEGRAM_SUPPORT_CHAT_ID включает вторую цель.
Имена проверить K1 на checkout Clipmkr до кода. Пустая/частичная/невалидная
конфигурация или дубли ID/токенов — ошибка старта. На первом этапе вторая тройка
целиком отсутствует, поэтому inbox Суфлёра пропускается без отправки.

Origin resolver и conversation URL закреплены; brand выводится по записи
статической таблицы, не из payload и не из URL. Env 0600, не Git/не HTML/не логи.
Ресурсы: 96 MiB/0.25 CPU/pids 64, read_only/nonroot/cap_drop ALL,
no-new-privileges; только существующая сеть helpdesk, без наружных портов.
Новый IP/SSRF исключение не нужны, если остаётся текущий endpoint/router IP;
хаб сверяет адрес /32 и сохраняет ssrf.enabled/прочие исключения.

## Надёжность и наблюдение

Один lookup и один send на доставку вместо двух. Sender не повторяет non-2xx,
Telegram тоже одна попытка. Следить за accepted/skipped/resolver_failed/
telegram_failed/delivered и очередью Libredesk вручную при ошибках. Метрики и
логи **relay** не содержат API response/payload/Basic/token URLs. Upstream
Libredesk может логировать payload на debug: хаб проверяет рабочий log level,
не включает debug и не читает реальную переписку для проверки. Health не
доказывает resolver permissions, маршрутизацию или доставку.

## Переход и откат

Сохранить закрытые конфиги, signing secret и единственную подписку. Проверить,
что параллельного старого глобального relay/дубликата подписки нет. Сначала
заменить процесс router-кодом с одной целью Clipmkr; затем атомарно добавить
проверенный профиль Суфлёра и пересоздать этот же процесс. Не создавать второй
relay или подписку. На каждом этапе local matrix/readback/provenance/health.

При ошибке Суфлёра убрать его целую тройку из config и оставить фильтр Clipmkr.
При общем дефекте — предыдущая фильтрующая ревизия, а при её отсутствии —
отключить Telegram до исправления. Нефильтрующий образ не возвращать.
