#!/bin/bash
# Копия базы Zakup.KG на другой диск. Запускается cron'ом раз в сутки, хранит 30 последних копий.
# Пример: sudo crontab -e  →  30 3 * * * /opt/zakup/server/deploy/backup.sh /mnt/backup
set -euo pipefail
umask 077 # в копии телефоны и ИНН: читать её может только владелец (root)
DEST="${1:?Укажите папку для копий, например /mnt/backup}"
SRC="${PB_DATA:-/opt/zakup/server/pb_data}"
mkdir -p "$DEST"
STAMP=$(date +%Y-%m-%d_%H%M)
# sqlite3 .backup делает целую копию даже во время работы сервера
sqlite3 "$SRC/data.db" ".backup '$DEST/data_$STAMP.db'"
tar -czf "$DEST/zakup_$STAMP.tar.gz" -C "$DEST" "data_$STAMP.db" -C "$SRC" storage 2>/dev/null || tar -czf "$DEST/zakup_$STAMP.tar.gz" -C "$DEST" "data_$STAMP.db"
rm -f "$DEST/data_$STAMP.db"
ls -1t "$DEST"/zakup_*.tar.gz | tail -n +31 | xargs -r rm -f
echo "Копия: $DEST/zakup_$STAMP.tar.gz"
