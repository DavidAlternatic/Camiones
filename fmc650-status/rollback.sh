#!/usr/bin/env bash
# Quita el indicador de estado FMC650 del contenedor.
#
#   ./rollback.sh                  # quita solo el bloque BEGIN/END (recomendado)
#   ./rollback.sh --restore FILE   # restaura un backup concreto (index.html.backup-AAAAMMDD-HHMM)
#
# No uses el antiguo /opt/flota/traccar/index.html.backup: es el index.html
# original de Traccar, sin el popup del tacógrafo.
set -euo pipefail

CONTAINER="${CONTAINER:-flota_traccar}"
TARGET=/opt/traccar/web/index.html
BACKUP_DIR="${BACKUP_DIR:-/opt/flota/traccar}"
HERE="$(cd "$(dirname "$0")" && pwd)"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

docker cp "$CONTAINER:$TARGET" "$work/current.html"
pre="$BACKUP_DIR/index.html.backup-$(date +%Y%m%d-%H%M%S)-prerollback"
[ -e "$pre" ] && { echo "ERROR: $pre ya existe" >&2; exit 1; }
cp "$work/current.html" "$pre"
echo "Copia del estado actual: $pre"

if [ "${1:-}" = "--restore" ]; then
  src="${2:?indica el fichero de backup}"
  grep -q 'id="tacho-popup"' "$src" || { echo "ERROR: $src no contiene el popup del tacógrafo" >&2; exit 1; }
  cp "$src" "$work/new.html"
else
  python3 "$HERE/inject.py" strip "$work/current.html" "$work/new.html"
fi
chmod 644 "$work/new.html"

docker cp "$work/new.html" "$CONTAINER:$TARGET"
n="$(docker exec "$CONTAINER" grep -c 'BEGIN FMC650-STATUS' "$TARGET" || true)"
echo "Rollback hecho (bloques FMC650 restantes: ${n:-0}). Recarga el navegador (Ctrl+F5)."
