#!/usr/bin/env bash
# Runs inside the "backup" container: every night at 02:00, dump + encrypt + prune.
# Run once now:   docker compose exec backup bash /backup.sh once
set -euo pipefail
apt-get update -qq >/dev/null 2>&1 && apt-get install -y -qq gnupg >/dev/null 2>&1 || true

run_backup() {
  local stamp file
  stamp=$(date +%Y%m%d_%H%M)
  file="/backups/sofem_${stamp}.dump"
  echo "[$(date)] backup start"
  pg_dump --format=custom --no-owner --no-privileges --file "$file"
  gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase "$BACKUP_PASSPHRASE" --output "$file.gpg" "$file"
  rm -f "$file"
  find /backups -name 'sofem_*.dump.gpg' -mtime +"${KEEP_DAYS:-30}" -delete
  echo "[$(date)] backup done: $file.gpg ($(du -h "$file.gpg" | cut -f1))"
}

if [ "${1:-}" = "once" ]; then run_backup; exit 0; fi

while true; do
  now=$(date +%s)
  next=$(date -d "tomorrow 02:00" +%s)
  [ "$(date +%H)" -lt 2 ] && next=$(date -d "today 02:00" +%s)
  sleep $(( next - now ))
  run_backup || echo "[$(date)] BACKUP FAILED"
done
