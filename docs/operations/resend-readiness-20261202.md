# Готовность почты Суфлёра на 2 декабря 2026 года

**Обновление 18:24 UTC:** Resend подключён, оба сервиса здоровы, настройки
закреплены в обёртке. [Квитанция активации](resend-activation-20261202.md).
Следующие три пункта — исторический снимок перед заполнением ключа.

- Публичный DNS возвращает DKIM TXT на `resend._domainkey.sufler.site`. `send.sufler.site` указывает CNAME на `send.forge.rmta.net`, где разрешаются SPF TXT и MX. Статус **Verified** в кабинете Resend и доставка письма пока не проверены. [Подключение домена](resend-sufler.md)
- Оба контейнера `web` и `worker-index` здоровы. В обоих `N6_MAIL_MODE=disabled`, поля ключа и отправителя пусты. В приватном `.secrets/customer-trust.env` уже указан режим `resend`, но `N6_RESEND_API_KEY` и `N6_MAIL_FROM` пусты. Запуск с таким набором параметров завершится ошибкой валидации. [Проверка настроек](../../packages/notifications/src/customer-mail-settings.ts) · [Compose](../../docker-compose.yml)
- `web` отправляет подтверждение почты и восстановление доступа. `worker-index` обрабатывает `purchase_mail_delivery`, которая на момент проверки пуста. Для покупки worker сохраняет тело письма и ключ `sufler-purchase-<intent_id>`, чтобы повторить тот же запрос после 429 или неизвестного результата. Максимум пять попыток в пределах 23 ч 50 мин с первой попытки. Запись без попыток истекает через семь дней, а исчерпанные попытки требуют сверки. `accepted` означает, что Resend принял сообщение и вернул его идентификатор. [Письма аккаунта](../../apps/web/src/server/customer-email-actions.ts) · [Хранилище отправок](../../packages/db/src/purchase-mail-delivery.ts) · [Срок действия ключей Resend](https://resend.com/docs/dashboard/emails/idempotency-keys)

## Активация после подтверждения домена

1. Получить подтверждение **Verified** для `sufler.site` и заполнить ключ с правом **Sending access** для этого домена и отправителя `Суфлёр <no-reply@sufler.site>`. [Инструкция Resend](resend-sufler.md)
2. Скопировать три строки `N6_MAIL_MODE=resend`, `N6_RESEND_API_KEY` и `N6_MAIL_FROM` в отдельный `.secrets/deployment/resend.env` с правами `0600`. Тут нужны только почтовые параметры. Перед запуском проверить, что в `purchase_mail_delivery` нет неожиданных `pending` или `sending` записей, поскольку worker начнёт их обрабатывать после включения.
3. Использовать текущую обёртку `.secrets/deployment/compose-current.sh`. Она закрепляет образы опубликованной версии и загружает основную `.env`. Проверка `config` с временными значениями показала, что дополнительный env-файл меняет только почтовые поля обоих сервисов. Перед пересозданием проверить фактическую конфигурацию без вывода секретов, включая `N6_PAYMENTS_MODE=off` для `web` и наличие ключа и отправителя в обоих сервисах.

   ```bash
   cd /home/rag-sales-chatbase
   unset N6_MAIL_MODE N6_RESEND_API_KEY N6_MAIL_FROM
   compose=(.secrets/deployment/compose-current.sh --env-file .secrets/deployment/resend.env)
   "${compose[@]}" config --quiet
   "${compose[@]}" up -d --no-deps --no-build --pull never --wait --wait-timeout 110 worker-index
   "${compose[@]}" up -d --no-deps --no-build --pull never --wait --wait-timeout 110 web
   curl -fsS --max-time 10 https://sufler.site/health
   ```

4. Проверить `healthy` и `N6_MAIL_MODE=resend` в обоих контейнерах. Для проверки доставки после согласования отправить письмо подтверждения или восстановления доступа на контролируемый тестовый адрес через приложение, сверить событие **Delivered** в Resend и получение письма. Проверку письма о покупке выполнить на тестовом стенде с тестовым платежом. [Состояние тестовых платежей](payment-test-state-20261202.md)
5. После успешной активации закрепить передачу этого env-файла в `compose-current.sh` перед пользовательскими аргументами и повторно проверить итоговую конфигурацию без секретов в выводе. Тогда обычное последующее пересоздание сохранит почтовые настройки. Для возврата к `disabled` сначала изменить `N6_MAIL_MODE` в этом приватном почтовом env-файле, затем пересоздать оба сервиса через ту же обёртку и проверить состояние. Шаг выполнен 2 декабря при активации; см. квитанцию выше.
