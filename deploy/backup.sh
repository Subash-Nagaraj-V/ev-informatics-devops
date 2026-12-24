#!/bin/sh
set -eu

COMPOSE_FILE="deploy/docker-compose.prod.yml"
ENV_FILE="deploy/.env.production"
BACKUP_DIR="$HOME/ev-backups"

cd "$(dirname "$0")/.."
mkdir -p "$BACKUP_DIR"

STAMP="$(date -u +%Y%m%d-%H%M%S)"
CONTAINER_BACKUP="/app/data/ev-backup-$STAMP.db"
HOST_BACKUP="$BACKUP_DIR/ev-backup-$STAMP.db"

docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T backend \
  node --input-type=module -e '
import Database from "better-sqlite3";
const source = new Database("/app/data/data.db", { readonly: true });
await source.backup(process.argv[1]);
source.close();
' "$CONTAINER_BACKUP"

docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
  cp backend:"$CONTAINER_BACKUP" "$HOST_BACKUP"

docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T backend \
  rm -f "$CONTAINER_BACKUP"

ls -1t "$BACKUP_DIR"/ev-backup-*.db 2>/dev/null |
  sed -n '15,$p' |
  while IFS= read -r old_backup; do
    rm -f "$old_backup"
  done
