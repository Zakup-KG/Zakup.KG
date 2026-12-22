# Zakup.KG на домашнем сервере

Инструкция для пилота: сервер дома, Ubuntu Server, «серый» IP, без домена и без затрат.
Доступ из интернета и https даёт бесплатный **Tailscale Funnel**: адрес будет вида
`https://zakup.<имя-сети>.ts.net`. Порты на роутере открывать не нужно, белый IP не нужен.

Когда появятся деньги, можно купить домен или перейти на VPS. Переезд — это копия папки `pb_data`.

## 1. Подготовка сервера

```bash
sudo apt update && sudo apt install -y git unzip sqlite3
sudo useradd --system --create-home --home-dir /opt/zakup --shell /usr/sbin/nologin zakup
sudo git clone https://github.com/Zakup-KG/Zakup.KG.git /opt/zakup/repo
sudo ln -s /opt/zakup/repo/server /opt/zakup/server
```

## 2. PocketBase

Папка `/opt/zakup` — домашняя папка пользователя `zakup`, она закрыта для других пользователей: `cd` в неё
не сработает, это нормально. Все команды ниже — через `sudo` с полными путями.

Скачайте PocketBase 0.43.x (последний выпуск 0.43, например 0.43.1) для **linux amd64** (ссылка в `server/README.md`).
Если архив скачан на другой компьютер, перенесите его на сервер: `scp pocketbase_0.43.1_linux_amd64.zip ЛОГИН@IP_СЕРВЕРА:~/`.

```bash
sudo unzip ~/pocketbase_0.43.1_linux_amd64.zip pocketbase -d /opt/zakup/server
sudo chmod +x /opt/zakup/server/pocketbase
sudo chown -R zakup:zakup /opt/zakup
sudo /opt/zakup/server/pocketbase --version
```

Вход разработчика в панель PocketBase (`/_/`). Почта может быть любой, даже несуществующей (например,
`admin@zakup.local`): на неё ничего не отправляется. Пароль — длинный и сложный: панель будет видна из интернета.
Сменить пароль — та же команда с новым паролем.

```bash
sudo -u zakup /opt/zakup/server/pocketbase superuser upsert admin@zakup.local 'длинный-сложный-пароль' --dir /opt/zakup/server/pb_data
```

## 3. Служба: сервер работает всегда

```bash
sudo cp /opt/zakup/server/deploy/zakup.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now zakup
systemctl status zakup          # должно быть active (running)
curl -s 127.0.0.1:8030/api/health
```

Сервер слушает только этот компьютер (`127.0.0.1:8030`), наружу его выводит Tailscale.
Порт 8030 должен быть свободен: `sudo ss -tlnp | grep 8030` ничего не выводит.

## 4. Tailscale Funnel: адрес в интернете с https

Если Tailscale уже стоит, сначала проверьте `tailscale serve status`: если там что-то настроено, команда из
пункта 3 заменит настройку на порту 443 — тогда откройте Zakup.KG на другом порту: `--https=8443`.

1. Установить и войти (бесплатный аккаунт, вход через Google, GitHub или Microsoft):

   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up --accept-dns=false
   ```

   Команда покажет ссылку: откройте её на телефоне или компьютере и войдите.
   `--accept-dns=false` оставляет DNS сервера как есть: это важно, если на нём работает AdGuard Home.
2. В панели Tailscale (login.tailscale.com → Machines) переименуйте компьютер в `zakup`.
   В DNS можно один раз выбрать красивое имя сети (tailnet name).
3. Открыть сервер в интернет:

   ```bash
   sudo tailscale funnel --bg 8030
   ```

   В первый раз команда попросит включить HTTPS и Funnel и даст ссылку: подтвердите и запустите команду ещё раз.
   Настройка сохраняется и переживает перезагрузку.
4. Узнать адрес:

   ```bash
   tailscale funnel status
   ```

   Например, `https://zakup.tail1234.ts.net`. Проверка с телефона через мобильный интернет: `https://<адрес>/api/health`.

### Если сервер — DNS для домашней сети (AdGuard Home)

- Tailscale ставьте с `--accept-dns=false` (шаг 1): тогда он не трогает DNS сервера и AdGuard работает как раньше.
- В панели Tailscale в DNS не включайте «Override local DNS» — это нужно только если вы сами хотите раздавать
  AdGuard устройствам Tailscale.
- Funnel не занимает порты 53 и 80 на домашней сети и не мешает AdGuard. Одно исключение: если в AdGuard включено
  шифрование (Settings → Encryption, HTTPS на порту 443) и `tailscale funnel` пишет, что порт занят, выключите там
  HTTPS или смените его порт.
- Проверка после установки: с телефона в домашнем Wi-Fi реклама так же блокируется, а `https://<адрес>/api/health`
  открывается и через Wi-Fi, и через мобильный интернет.

## 5. Первый запуск Zakup.KG

- Панель PocketBase: `https://<адрес>/_/`. Settings → Application: укажите имя `Zakup.KG` и адрес `https://<адрес>`.
  **Панель открывается только не из интернета** (`pb_hooks/security.pb.js`): из интернета на `/_/` — «не найдено».
  Открыть её можно: с компьютера или телефона, где установлено и включено приложение Tailscale с вашим аккаунтом
  (тот же адрес `https://<адрес>/_/`), или через SSH: `ssh -L 8030:127.0.0.1:8030 ЛОГИН@IP_СЕРВЕРА`, затем
  `http://127.0.0.1:8030/_/` в браузере.
- Первый админ Zakup.KG: коллекция `admins` → New record: телефон полностью (`+996…`), имя, active = да, пароль.
- Админка: `https://<адрес>/admin/`, сайт для магазинов и поставщиков: `https://<адрес>/app/`.
- В админке → Справочники → Документы загрузите оферту и политики, когда юристы их утвердят.

## 6. Приложение для телефона

Сейчас при первом входе приложение просит адрес сервера: туда вводится `https://<адрес>`.
Чтобы адрес был зашит в приложение и магазинам ничего не нужно было вводить:

1. GitHub → репозиторий → Settings → Secrets and variables → Actions → вкладка **Variables** →
   New repository variable: имя `ZAKUP_SERVER`, значение `https://<адрес>`.
2. Следующая сборка (после любого изменения в `mobile/` на main или запуск вручную в Actions) выпустит APK
   с этим адресом в Releases (`mobile-latest`).

Адрес можно поменять в настройках приложения, если сервер переедет.

## 7. Резервные копии

Без копий одна поломка диска — и пропадут все заказы и долги. Нужен второй диск или флешка,
например подключённая в `/mnt/backup`. Ниже `/mnt/backup` — пример: подставьте папку на своём втором диске
и создайте её: `sudo mkdir -p /путь/zakup-backup`.

```bash
sudo crontab -e
# добавить строку: копия каждый день в 03:30, хранятся 30 последних
30 3 * * * /opt/zakup/server/deploy/backup.sh /mnt/backup
```

Проверить сразу: `sudo /opt/zakup/server/deploy/backup.sh /mnt/backup`.

Копия на втором диске спасает от поломки первого, но не от пожара или кражи. Если на сервере есть **Duplicati**,
добавьте в нём задание: источник — папка `/mnt/backup`, назначение — облако (Google Диск даёт 15 ГБ бесплатно),
раз в сутки после 04:00. Папку `pb_data` напрямую Duplicati не отдавайте: база во время работы может скопироваться
наполовину, а `backup.sh` делает целую копию.

Восстановление: остановить сервер, распаковать архив, положить `data_….db` как `pb_data/data.db`, папку `storage`
в `pb_data/`, запустить сервер.

## 8. Push-уведомления

Без этого раздела телефон с закрытым приложением сам проверяет уведомления примерно раз в 15 минут. С Firebase
(бесплатно) push приходит сразу. Работает на Android; для iPhone нужен платный аккаунт Apple.

**Проект Firebase** (один раз, в браузере):

1. <https://console.firebase.google.com> → создать проект, например `zakup-kg`. Google Analytics не нужна.
2. Добавить приложение **Android**, имя пакета — ровно `kg.zakup.zakup_kg`. Скачать `google-services.json`; остальные шаги
   мастера пропустить.
3. Настройки проекта → «Сервисные аккаунты» (Service accounts) → «Создать новый закрытый ключ». Скачается ещё один `.json`.

**Второй файл — секретный ключ.** Кто его получит, сможет слать push от имени Zakup.KG. Не присылайте его в чаты и не
кладите в репозиторий.

**Приложение.** GitHub → репозиторий → Settings → Secrets and variables → Actions → Secrets → New repository secret: имя
`GOOGLE_SERVICES_JSON`, значение — всё содержимое `google-services.json`. Push появятся в следующей сборке APK.

**Сервер.** Перенесите секретный ключ на сервер (например, `scp ключ.json ЛОГИН@IP_СЕРВЕРА:~/firebase-key.json`) и выполните:

```bash
sudo install -o zakup -g zakup -m 600 ~/firebase-key.json /opt/zakup/firebase-key.json
rm ~/firebase-key.json
which curl openssl
sudo systemctl restart zakup
```

Последняя проверка должна показать два пути. Если чего-то нет: `sudo apt install -y curl openssl`.

**Проверка:** войдите в новое приложение, закройте его (смахните из списка) и отправьте рассылку из админки. Push должен
прийти за несколько секунд. Не пришёл — Панель PocketBase → Logs, поиск «Push»: там причина. Пустые Logs и нет телефона в
коллекции `push_devices` — приложение собрано без `GOOGLE_SERVICES_JSON` или нет разрешения на уведомления.

Выключить push: удалить `/opt/zakup/firebase-key.json`. Приложения вернутся к проверке раз в 15 минут после следующего запуска.

## 9. Обновление

```bash
sudo -u zakup git -C /opt/zakup/repo pull
sudo systemctl restart zakup
journalctl -u zakup -n 50       # журнал: ошибки миграций видны здесь
```

Миграции базы применяются сами при запуске. Перед обновлением полезно сделать копию (раздел 7).

## Безопасность

- Вход защищён от перебора паролей: не больше 10 попыток в минуту с одного адреса
  (миграция `1765000000_rate_limits.js`). Проверка после установки: Панель PocketBase → Logs → у запросов из интернета
  в колонке IP должен быть настоящий адрес клиента, а не `127.0.0.1`. Если везде `127.0.0.1`, напишите разработчику:
  значит, Tailscale не передаёт адрес, и ограничение не работает.
- Панель PocketBase `/_/` из интернета закрыта (см. раздел 5).
- Магазины не видят данные других магазинов; поставщик видит только магазины своих заказов.

## Что учесть

- Нет света или интернета — Zakup.KG недоступен для всех. ИБП на сервер и роутер сильно помогает.
- Обновляйте систему: `sudo apt update && sudo apt upgrade` раз в неделю-две.
- Вход на сервер по SSH — только по ключу, пароль для SSH лучше отключить.
- Политика конфиденциальности обещает шифрованное соединение: используйте только адрес `https://`.
