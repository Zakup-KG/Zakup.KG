#!/usr/bin/env bash
# Собирает веб-версию приложения и кладёт её в server/pb_public/mobile (открывается по адресу /mobile/ сервера).
# Запуск из папки mobile: bash tool/build_web.sh
set -euo pipefail
cd "$(dirname "$0")/.."
flutter build web --release --base-href /mobile/ --no-web-resources-cdn
rm -rf ../server/pb_public/mobile
cp -r build/web ../server/pb_public/mobile
# Оставляем только нужные браузеру файлы движка, без отладочных символов и запасных вариантов
cd ../server/pb_public/mobile/canvaskit
find . -name '*.symbols' -delete
rm -rf skwasm* wimp* webparagraph
cd ..
rm -f flutter.js.map .last_build_id
echo "Готово: server/pb_public/mobile"
