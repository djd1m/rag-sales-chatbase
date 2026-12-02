# Требования и критерии приёмки

Статус: проект решения, без реализации. Владелец запросил план 2 декабря 2026.

## Исходное состояние и единица гарантии

Inbox Clipmkr имеет наблюдавшийся admin ID 1, Суфлёра — 2; перед выпуском
нужен readback UUID/ID. Подписки message.created глобальные. Message.InboxID
скрыт json:"-". Версию рабочего backend и relay проверяет хаб.
Гарантия маршрутизации относится к **одной HTTP-доставке webhook**: один lookup,
одна выбранная цель, максимум одна Telegram-попытка. Повторная внешняя доставка
того же события — отдельная попытка, может увидеть уже другой inbox. Нет
гарантии event-time классификации, отсутствия дублей или exactly-once.

## Functional requirements

- FR-1: после HMAC сырых байтов и допуска публичного сообщения контакта один раз
  GET `/api/v1/conversations/{uuid}` по подписанному conversation_uuid. Ответ
  data.uuid совпадает с UUID запроса, data.inbox_id — положительный safe integer.
  Выбрать ровно одну цель статического allowlist по этому ID. Не использовать
  payload.inbox_id, email, имя, текст, второй lookup или broadcast.
- FR-2: один router-процесс и ровно одна активная подписка message.created для
  Telegram. Отдельные bot token/chat ID продуктов, уникальные ID маршрутов и
  токены; перед включением сверить реальные bot ID и chat ID с профилями.
  Никакого default route на Clipmkr. Чужой/неизвестный inbox → 204, ноль отправок.
- FR-3: private notes, outgoing/agent и события кроме message.created не вызывают
  resolver и Telegram. webhook.test даёт 204 без отправки. Первое и последующие
  публичные incoming/contact сообщения обрабатываются одинаково.
- FR-4: Telegram получает только фиксированное имя продукта и каноническую ссылку
  support.clipmkr.ru по проверенному conversation UUID. Текст, контактные данные,
  произвольные URL, cookies и credentials не пересылаются и не логируются.
- FR-5: resolver использует API key/secret отдельного сервисного агента с
  conversations:read + conversations:read_all либо доказанно более узким доступом.
  Origin закреплён, HTTPS без redirect; admin login/password не runtime credentials.
- FR-6: resolver 401/403/404/429/5xx, timeout, malformed/oversize JSON, чужой UUID
  или неверный ID → 503, ноль отправок, безопасный счётчик ошибки. Без fallback,
  retry или кэша принадлежности. Следующее событие того же UUID делает новый lookup.
  Проверенный sender не повторяет non-2xx, поэтому возможна потеря уведомления;
  нужны наблюдение/ручная сверка очереди Libredesk, без обещания guaranteed delivery.
- FR-7: сначала заменить единственный relay Clipmkr фильтрующим router с одним
  маршрутом Clipmkr, сохранив endpoint и signing secret. Только затем добавить
  маршрут Суфлёра. Вторую подписку/параллельный старый relay не запускать. Откат —
  предыдущая фильтрующая ревизия либо отключение Telegram; старую нефильтрующую не возвращать.
- FR-8: реальный выпуск выполняется хабом на VPS поддержки по проверенной ревизии.
  Ключи Clipmkr на VPS Суфлёра не переносить. Токен Суфлёра передавать хабу age
  с проверкой SHA/target/получателя. Прочие сервисы, inbox и роли операторов не менять.

## Non-functional requirements

- NFR-1: HMAC-SHA256/constant-time до JSON parse; тело и ответ API ограничены 1 MiB;
  один lookup 1.5 с + одна Telegram-попытка 2 с на доставку, в бюджете обработчика
  5 с и подтверждённого webhook.timeout. Telegram-запрос redirect:error.
- NFR-2: максимум 4 одновременных обработчика, превышение → 503 без очереди;
  освобождение слота в finally. Начальный бюджет router 96 MiB/0.25 CPU/pids 64,
  read_only/nonroot/cap_drop ALL, только сеть helpdesk, без наружных портов.
- NFR-3: логи event/reason/product и счётчики; никаких Basic headers, bot-token URL,
  API bodies и приватных env в ошибках. Локальные тесты полностью подменяют API/Telegram.

## Границы и release inputs

Общий router держит оба токена: увеличенный blast radius и общая точка отказа
приняты как явный архитектурный trade-off плана, не как доказанная готовность.
Нужны bot token/chat ID, service API pair, ресурсный запас и выполнение хабом.
Новую сервисную роль при необходимости создавать отдельно, права Admin не менять.
Очередь/дедупликация и диалог с оператором в Telegram не входят в change.
Тестовые сообщения в реальные чаты этим планом не разрешены: проверка доставки
через отдельно согласованное событие либо обычное обращение владельца.
