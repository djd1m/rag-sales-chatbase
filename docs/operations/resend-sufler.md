# Подключение домена Суфлёра к Resend

Проверено 2 декабря 2026. DKIM и Return-Path уже видны в публичном DNS Суфлёра;
существующие совпадающие записи не нужно создавать повторно. Статус Verified
ещё требуется проверить в Resend. Схема соответствует интеграции Clipmkr:
серверный ключ Resend и отдельный адрес отправителя. У Суфлёра свои переменные
`N6_RESEND_API_KEY`, `N6_MAIL_FROM`, `N6_MAIL_MODE`; у Clipmkr — префикс `N5_`.
[Пример Clipmkr](https://github.com/djd1m/clipmkr/blob/main/.env.example#L93).

1. Откройте [Domains](https://resend.com/domains), выберите **Add Domain**
   и укажите `sufler.site`, если отправитель должен быть `no-reply@sufler.site`.
   Проверка только `mail.sufler.site` не разрешает отправку с корневого домена.
   Для выбранного адреса проверяем именно `sufler.site`.
2. Регион отправки можно выбрать **Ireland (eu-west-1)**. Это рекомендация для
   Суфлёра, а не утверждение о текущем регионе Clipmkr.
   Return-Path оставьте стандартным `send`. Входящая почта для этой задачи не нужна.
3. Перенесите **все записи, показанные Resend**, в DNS-зону `sufler.site`.
   Копируйте тип, имя, значение и приоритет MX из своего кабинета.
   Resend может предложить CNAME или набор TXT/MX — не заменяйте его старым
   примером из интернета и не копируйте DKIM Clipmkr.
4. На момент проверки NS домена указывают на Yandex Cloud DNS. В консоли откройте
   **Cloud DNS → зона sufler.site → Создать запись**. TTL можно поставить 600.
   Сохраняйте имеющиеся A-записи сайта и записи другой почтовой службы.
   Если DNS-панель добавляет имя зоны автоматически, не вписывайте его повторно.
5. В Resend нажмите проверку записей и дождитесь **Verified**.
6. В [API Keys](https://resend.com/api-keys) создайте отдельный ключ
   `sufler-production`: **Sending access**, домен **sufler.site**.
7. Заполните локальный приватный файл
   `/home/rag-sales-chatbase/.secrets/customer-trust.env`:

   ```dotenv
   N6_RESEND_API_KEY=re_ВАШ_КЛЮЧ
   N6_MAIL_FROM=Суфлёр <no-reply@sufler.site>
   ```

   Это строки файла, не команды терминала. Ключ в чат и GitHub не отправляйте.
   После заполнения сообщите, что домен Verified и файл готов. Режим `resend`
   включается при подключении проверенной конфигурации к web и worker.

Sending-only ключ может не разрешать API чтения списка доменов; такой отказ
сам по себе не означает, что отправка не работает. Проверка DNS/статуса и
фактическая доставка письма — разные этапы. До реального отправленного письма
нельзя заявлять, что доставка проверена.

## Источники

- [Resend: добавление и проверка домена](https://resend.com/docs/add-a-domain).
- [Resend: API key и ограничение домена](https://resend.com/docs/create-an-api-key).
- [Resend: регионы отправки](https://resend.com/docs/dashboard/domains/regions).
- [Yandex Cloud: создание DNS-записи](https://yandex.cloud/ru/docs/dns/operations/resource-record-create).
