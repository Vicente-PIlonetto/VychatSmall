#!/usr/bin/env bash
# Backup diário do VyChat: banco (via .backup do SQLite, seguro com WAL) + uploads.
# Mantém os últimos KEEP_DAYS backups.
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${BACKUP_DIR:-$ROOT/../VychatSmall-backup/daily}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date +%Y-%m-%d_%H%M)"
DB="$ROOT/backend/data/chat.sqlite"

mkdir -p "$DEST"

cd "$ROOT/backend"
node -e '
  const Database = require("better-sqlite3");
  const [src, dst] = process.argv.slice(1);
  const db = new Database(src, { readonly: true, fileMustExist: true });
  db.backup(dst).then(() => { db.close(); }).catch((e) => { console.error(e); process.exit(1); });
' "$DB" "$DEST/chat-$STAMP.sqlite"

tar -czf "$DEST/uploads-$STAMP.tar.gz" -C "$ROOT" uploads
gzip -f "$DEST/chat-$STAMP.sqlite"

find "$DEST" -maxdepth 1 -type f \( -name 'chat-*.sqlite.gz' -o -name 'uploads-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete

echo "Backup ok: $DEST (chat-$STAMP.sqlite.gz, uploads-$STAMP.tar.gz)"
