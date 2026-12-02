# Отдельный канал поддержки Суфлёра

Статус на 2 декабря 2026, 20:35 UTC: **административный доступ импортирован,
отдельный inbox создан и подключён к сайту**. [Квитанция и границы проверки](support-activation-20261202.md).
Ниже — инструкция выполненной настройки. Тестовые письма и обращения не отправлялись.
Создать канал нужно в существующем [Libredesk](https://support.clipmkr.ru/),
с тем же оператором поддержки, отдельными UUID и JWT-ключом Суфлёра.

## Настройки канала

| Поле | Значение |
| --- | --- |
| Name / Brand name | `Суфлёр` |
| Channel | `livechat` |
| Website URL | `https://sufler.site` |
| Trusted domains | `sufler.site` — без схемы, пути и wildcard |
| Secret key | Новый случайный секрет, минимум 32 байта, без пробелов; не ключ Clipmkr |
| Visitors → Allow start conversation | Выключено |
| Users → Allow start conversation | Включено |
| Conversation continuity / linked email inbox | None / `null` |
| Campaigns, pre-chat form, CSAT | Выключены |

Trusted domains превращаются в CSP `frame-ancestors 'self' sufler.site`.
Это разрешение встраивания для origin Суфлёра, а не HTTP CORS-список.
Валидация Libredesk отклоняет `https://sufler.site` именно в этом поле.
Корневой HTTPS URL остаётся в Website URL и настройках приложения.

## Создание через панель

1. Войти существующим администратором в `https://support.clipmkr.ru/`.
   Если учётные данные недоступны, заполнить приватный файл
   `.secrets/support-admin.env` с правами `0600` по выданному шаблону;
   пароль не помещать в Git, команды или публичный отчёт.
2. Открыть **Admin → Inboxes → New → Live chat**. До сохранения проверить,
   что inbox Суфлёра ещё не существует; существующий использовать повторно.
3. В General, Conversations и **Setup → Security** выставить значения таблицы.
   Новый секрет сначала сохранить в приватном окружении. После сохранения API
   возвращает замаскированное значение, исходный ключ восстановить нельзя.
4. Сохранить; записать публичный UUID из Setup отдельно от числового admin ID.
5. Проверить доступ того же действующего оператора. При его существующих правах
   `conversations:read_all`, `conversations:read`, `messages:read` отдельный inbox
   виден в общей очереди; ответ требует `messages:write`. Не создавать нового
   сотрудника и не расширять роли, если текущего доступа достаточно.
6. Проверить существующие automations. Если маршрутизация завязана на inbox
   Clipmkr, создать отдельное правило **New conversation**, условие **Inbox =
   Суфлёр**, назначение той же команды/агента. Ограничить правило новым inbox;
   учитывать порядок правил и `first_match`. Общие правила Clipmkr не менять.

## Штатный API вместо панели

Контракт проверен по официальному исходнику
[`f8af161`](https://github.com/abhinavxd/libredesk/tree/f8af161763005454c39d0f6eef8d15bfc2648848).
Совпадение SDK с этим исходником не доказывает версию backend: до записи
сверить фактический ответ списка inbox и доступные поля текущего экземпляра.

1. `POST /api/v1/auth/login`, `Content-Type: application/json`, JSON
   `{"email":"<логин администратора>","password":"<приватное значение>"}`.
   Сохранить cookie jar в приватном файле. Вход меняет штатные сессию,
   отметку входа и аудит.
2. `GET /api/v1/agents/me` — проверить активного агента и `inboxes:manage`.
   `GET /api/v1/inboxes` — исключить повторное создание. Чтение отдельной
   конфигурации: `GET /api/v1/inboxes/<числовой id>`.
3. `POST /api/v1/inboxes` с cookie jar, `Content-Type: application/json`
   и `X-CSRFTOKEN`, равным cookie `csrf_token`. Секрет подставляет процесс из
   приватного файла в память; тело запроса и заголовки не печатать.
   Пример достаточного тела для проверенного контракта:

   ```json
   {
     "name": "Суфлёр", "channel": "livechat", "enabled": true,
     "csat_enabled": false, "prompt_tags_on_reply": false,
     "linked_email_inbox_id": null, "secret": "<НОВЫЙ_ПРИВАТНЫЙ_СЕКРЕТ>",
     "config": {
       "brand_name": "Суфлёр", "website_url": "https://sufler.site",
       "theme": "system", "language": "ru-RU", "fallback_language": "ru-RU",
       "trusted_domains": ["sufler.site"], "blocked_ips": [],
       "branding": {
         "light": {"colors": {"primary": "#2563eb"}},
         "dark": {"colors": {"primary": "#60a5fa"}}
       },
       "launcher": {"position": "right", "icon_scale": 100,
         "spacing": {"side": 20, "bottom": 20}},
       "session_duration": "1h", "campaigns": [], "home_apps": [],
       "visitors": {"allow_start_conversation": false, "quick_replies": []},
       "users": {"allow_start_conversation": true, "quick_replies": [],
         "start_conversation_button_text": "Написать в поддержку"},
       "features": {"emoji": true, "file_upload": false, "transcript": false},
       "prechat_form": {"enabled": false, "fields": [],
         "visitors": {"enabled": false, "fields": []},
         "users": {"enabled": false, "fields": []}}
     }
   }
   ```

4. Проверить успешный envelope `data`, сохранить `data.id` и `data.uuid`.
   Повторить `GET /api/v1/inboxes/<id>` и сравнить только поля нового inbox:
   имя, `livechat`, enabled, UUID, trusted domains, visitors/users, отсутствие
   linked email. При таймауте POST сначала перечитать список, не повторять POST
   вслепую. Обновление существующего inbox — `PUT /api/v1/inboxes/<id>` с полной
   конфигурацией, а не PATCH.
5. Для проверки маршрутизации доступны
   `GET /api/v1/automations/rules?type=new_conversation` и
   `GET /api/v1/agents/me/teams`. Создание правила требует `automations:manage`
   и `POST /api/v1/automations/rules`; проще воспроизвести существующее
   назначение через панель, изменив условие inbox на новый числовой ID.

Источники контракта:
[вход](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/cmd/login.go),
[маршруты](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/cmd/handlers.go),
[CSRF](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/cmd/middlewares.go),
[проверка inbox](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/cmd/inboxes.go),
[JSON-модель](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/internal/inbox/models/models.go).

## Подключение Суфлёра и границы проверки

После создания сохранить на сервере в `.secrets/customer-trust.env`:

```dotenv
N6_SUPPORT_MODE=libredesk
N6_SUPPORT_BASE_URL=https://support.clipmkr.ru
N6_SUPPORT_INBOX_ID=<UUID_НОВОГО_INBOX>
N6_SUPPORT_JWT_SECRET=<ТОТ_ЖЕ_НОВЫЙ_СЕКРЕТ>
```

Compose уже передаёт эти переменные в web; файл нужно явно подключить к
источнику Compose environment и пересоздать web. Само наличие файла его не
подключает. UUID берётся из `uuid`, не из числового `id`. До подключения
проверенной конфигурации оставить `N6_SUPPORT_MODE=disabled`.

Текущий [сервер выдачи JWT](../../apps/web/src/server/customer-support-session.ts)
принимает только активную сессию с подтверждённым текущим email
(`account.email_verified_at IS NOT NULL`). Без работающего подтверждения почты
канал останется недоступным для неподтверждённых аккаунтов; не обходить это
ручной отметкой в БД. JWT — HS256 на 60 секунд: `external_user_id=sufler:<account_id>`,
текущий `email`, `first_name=Клиент`, `exp`. Требования совпадают с
[официальным Widget API](https://support.libredesk.io/en/articles/widget-api).

Суфлёр проверяет целостность SDK и готовность iframe. 2 декабря публичный
`/widget.js` по SHA-384 совпал с закреплённым значением
[`customer-support-sdk-integrity.ts`](../../apps/web/src/lib/customer-support-sdk-integrity.ts).
Это проверка загрузчика, не подтверждение готовности нового канала.

История виджета ограничена одновременно contact и inbox: проверены
[SQL списка](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/internal/conversation/queries.sql),
[доступ к отдельному диалогу](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/cmd/chat.go)
и [привязка сессии к inbox](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/cmd/widget_middleware.go).
Однако контакты общие для сервиса. При одинаковом email и разных непустых
`external_user_id` создаются разные контакты; существующий контакт без external
ID может получить ID Суфлёра при первом обмене JWT. Это следует из
[`syncContact`](https://github.com/abhinavxd/libredesk/blob/f8af161763005454c39d0f6eef8d15bfc2648848/internal/user/contact.go).
Операторская карточка может объединять историю разных inbox; отдельный канал
не является изоляцией арендаторов или гарантией отдельных контактных карточек.

Без отправки сообщений можно проверить административный readback,
`GET /api/v1/widget/chat/settings?inbox_id=<uuid>` и CSP страницы
`/widget?inbox_id=<uuid>&parent_origin=https%3A%2F%2Fsufler.site`.
В рамках этого аудита не вызывались `auth/exchange`, `conversations/init`,
message или почтовая проверка:
обмен JWT способен создать/обновить контакт. Фактическое открытие виджета,
раздельная история при одинаковом email и получение ответа оператором
**не проверены**. Отдельная проверка с управляемыми аккаунтами необходима перед
заявлением о полной готовности; текущий этап не создаёт тестовых обращений.

Актуальные сведения Clipmkr:
[существующий персональный оператор](https://github.com/djd1m/clipmkr/blob/d35c15bdbf3f01e4188d4a7494f06bc021b38906/docs/research/support-access/owner-access-2026-11-05.md),
[общая очередь и права](https://github.com/djd1m/clipmkr/blob/d35c15bdbf3f01e4188d4a7494f06bc021b38906/docs/research/support-access/README.md).
После фактической операции заменить ожидающий статус квитанцией создания,
readback и маршрутизации, не публикуя пароль, JWT или ключ inbox.
