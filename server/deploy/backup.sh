#!/bin/bash
# Копия базы Zakup.KG на другой диск. Запускается cron'ом раз в сутки, хранит 30 последних копий.
# Пример: sudo crontab -e  →  30 3 * * * /usr/local/sbin/zakup-backup /mnt/backup
set -euo pipefail
umask 077 # в копии телефоны и ИНН: читать её может только владелец (root)
DEST="${1:?Укажите папку для копий, например /mnt/backup}"
SRC="${PB_DATA:-/opt/zakup/server/pb_data}"
mkdir -p "$DEST"
STAMP=$(date +%Y-%m-%d_%H%M)
ERR=""
# sqlite3 .backup делает целую копию даже во время работы сервера; копию сразу проверяем
[ -s "$SRC/data.db" ] || ERR="нет базы $SRC/data.db"
[ -n "$ERR" ] || sqlite3 "$SRC/data.db" ".backup '$DEST/data_$STAMP.db'" || ERR="база не скопировалась"
[ -n "$ERR" ] || [ "$(sqlite3 "$DEST/data_$STAMP.db" 'PRAGMA quick_check')" = ok ] || ERR="база в копии повреждена"
if [ -z "$ERR" ]; then
  FILES=(-C "$DEST" "data_$STAMP.db")
  if [ -d "$SRC/storage" ]; then FILES+=(-C "$SRC" storage); fi # фото и документы
  RC=0
  tar -czf "$DEST/.zakup-new.tar.gz" "${FILES[@]}" || RC=$?
  # Код 1 — какой-то файл изменился, пока его читали (поставщик грузит фото): остальное в архиве на месте. Раньше в этом
  # случае архив молча оставался без единого фото. Код 2 и больше — настоящая ошибка: нет места, диск отключился.
  if [ "$RC" -le 1 ]; then mv "$DEST/.zakup-new.tar.gz" "$DEST/zakup_$STAMP.tar.gz"; else ERR="архив не записался, код $RC"; fi
fi
rm -f "$DEST/data_$STAMP.db"
# Не вышло — прежние копии не трогаем
if [ -n "$ERR" ]; then echo "ОШИБКА, копия не сделана: $ERR" >&2; exit 1; fi
ls -1t "$DEST"/zakup_*.tar.gz | tail -n +31 | xargs -r rm -f
echo "Копия: $DEST/zakup_$STAMP.tar.gz, фото и документов: $(tar -tzf "$DEST/zakup_$STAMP.tar.gz" | grep -c '^storage/.*[^/]$' || true)"
