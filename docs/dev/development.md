# Разработка: запуск, сборка, проверка

## Сервер

1. Скачайте PocketBase **0.43.1** для своей системы с сайта автора: <https://ganigeorgiev.com/pocketbase> (в выпусках на
   GitHub версии 0.43 нет) и положите файл `pocketbase` (или `pocketbase.exe`) в `server/`. Бинарник и
   `pb_data/` в git не попадают.
2. Запуск:

   ```bash
   cd server
   ./pocketbase serve
   ```

   Миграции применяются сами. Сайт — `http://127.0.0.1:8090/app/`, админка — `/admin/`, приложение в браузере — `/mobile/`,
   служебная панель — `/_/`.
3. Служебный вход разработчика:

   ```bash
   ./pocketbase superuser upsert you@example.com 'пароль'
   ```

4. Первый сотрудник Zakup.KG: в панели `/_/` коллекция `admins` → новая запись (телефон `+996…`, имя, `active`, пароль).

Для телефона в той же сети Wi-Fi: `start-phone.bat` (Windows) или `./pocketbase serve --http 0.0.0.0:8090`. Адрес
компьютера (например `192.168.1.10:8090`) вписывается только в сборке для разработки (`flutter run`): в выпусках адрес
сервера встроен и скрыт.

Установка боевого сервера на домашний компьютер — `server/deploy/README.md`.

## Проверка сервера

```bash
./pocketbase serve &
./pocketbase superuser upsert su@example.com supass12345
PB_SU_EMAIL=su@example.com PB_SU_PASSWORD=supass12345 node tests/smoke.mjs
```

Тест создаёт свои записи, запускайте его на чистой базе. Ограничение частоты запросов на него не действует: запросы с
`127.0.0.1` не ограничиваются. В GitHub он запускается сам при изменениях в `server/`
(`.github/workflows/server.yml`) на PocketBase **0.43.1**, той же версии, что на боевом сервере. Бинарник берётся из
образа Docker `ghcr.io/muchobien/pocketbase` и сверяется с контрольной суммой файла с боевого сервера: не совпала — тест
останавливается.

**Обновляя PocketBase на сервере**, поменяйте в `server.yml` версию (`PB_VERSION`), образ (`PB_IMAGE`) и сумму
(`PB_SHA256`, команда `sudo sha256sum /opt/zakup/server/pocketbase`). Версии ведут себя по-разному: правило, которое
работало на 0.40.6, на 0.43.1 скрыло магазин от доставщика.

## Приложение (Flutter 3.50.1)

```bash
cd mobile
flutter pub get
flutter run                 # телефон или эмулятор
flutter analyze --no-fatal-infos
flutter test                # форматы, даты, перевод, хранение фото
bash tool/build_web.sh      # веб-версия в server/pb_public/mobile
```

Материальные виджеты подключены пакетом `material_ui` (с Flutter 3.47 они вынесены из SDK): импортируйте
`package:material_ui/material_ui.dart`, а не `package:flutter/material.dart`.

**Генерируемые файлы, не править руками:**

| Файл | Откуда | Команда |
|---|---|---|
| `lib/i18n_ky.dart` | словарь сайта `pb_public/app/js/i18n.js` | `node tool/gen_i18n.mjs` |
| `lib/icons_mvp.dart` | `<symbol id="i-…">` в `mockups/mvp.html` | `python3 tool/gen_icons.py` |
| `server/pb_public/mobile/` | сборка Flutter web | `bash tool/build_web.sh` |

Новую фразу интерфейса добавляйте в словарь сайта (`KY` в `i18n.js`) и перегенерируйте `i18n_ky.dart`. Фразы, которые
есть только в приложении, — в `_extra` в `lib/i18n.dart`. Названия товаров, компаний и адреса не переводятся: их не
пропускают через `tr()`.

## Сборка для телефонов (CI)

`.github/workflows/mobile.yml` запускается при изменениях в `mobile/` и вручную. Делает `flutter analyze`,
`flutter test`, APK и IPA без подписи Apple и выкладывает их в Releases: `mobile-latest` из `main`, `mobile-test` из других
веток. Если сборка iPhone упала, APK всё равно выкладывается. APK два: `zakup-kg.apk` для современных телефонов (arm64,
около 30 МБ) и `zakup-kg-old.apk` для старых 32-битных (armeabi-v7a, около 27 МБ). Сервер проверяет отдельный
`.github/workflows/server.yml` (smoke-тест, см. выше).

Настройки сборки в GitHub (Settings → Secrets and variables → Actions):

| Имя | Вид | Что это |
|---|---|---|
| `ZAKUP_SERVER` | переменная | Адрес боевого сервера; встраивается в выпуск (`--dart-define`), на экране не показывается |
| `GOOGLE_SERVICES_JSON` | секрет | Содержимое `google-services.json` из Firebase; без него приложение собирается без push |
| `ANDROID_KEYSTORE_BASE64` | секрет | Ключ подписи Android в base64 |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | секреты | Пароль хранилища, имя ключа, пароль ключа |

APK подписан постоянным ключом Zakup.KG, поэтому новая версия ставится поверх старой. Копия ключа хранится у владельца
вне репозитория; потеря ключа означает, что обновления придётся ставить с удалением приложения. Выпуск соединяется с
сервером только по https; http разрешён лишь в сборке для разработки.

## Как вносить изменения

**Схема базы.** Не правьте старые миграции: добавьте новый файл `server/pb_migrations/<timestamp>_<что>.js` с `migrate(up,
down)`. Правило доступа меняйте заменой строки, как в `1764600005_courier_payment.js`, чтобы откат работал.

**Серверная логика** — в хуках `pb_hooks/*.pb.js`. Общие функции — в `pb_hooks/lib/zakup.js`, подключаются внутри
обработчика: ``const z = require(`${__hooks}/lib/zakup.js`)``. Ошибки для пользователя — `throw new BadRequestError("…")`
понятным русским текстом: клиенты показывают его как есть.

**Новая функция для пользователей — чек-лист:**

1. Миграция и правила доступа; хук, если сервер должен что-то проверить или поставить сам.
2. Проверка в `tests/smoke.mjs`: и что разрешено, и что запрещено.
3. Приложение (`mobile/lib`) и сайт (`pb_public/app/js`) — оба.
4. Кыргызский перевод новых фраз.
5. Админка, если сотрудникам нужно это видеть; описание действия в `describeAdminAction`.
6. README и документация в `docs/`. Новые данные о пользователе, внешний сервис или другой доступ к данным — ещё и
   [Политика](../legal/privacy-policy.md) на обоих языках: таблица «что где поправить» — в `docs/legal/README.md`.
7. Пересобрать веб-версию приложения (`tool/build_web.sh`).

**Ветки.** Работа идёт в ветках `claude/…` и вливается в `main` через pull request.
