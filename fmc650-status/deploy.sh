#!/usr/bin/env bash
# Despliega el indicador de estado FMC650 en el index.html del contenedor.
#
#   ./deploy.sh              # todos los camiones
#   ONLY_IDS=3 ./deploy.sh   # solo el camión con id 3 de Traccar (prueba)
#
# Idempotente (quita el bloque anterior antes de insertar) y siempre deja
# un backup con fecha en $BACKUP_DIR sin sobrescribir ninguno existente.
# OJO: docker cp no sobrevive a recrear el contenedor desde la imagen.
set -euo pipefail

CONTAINER="${CONTAINER:-flota_traccar}"
TARGET=/opt/traccar/web/index.html
BACKUP_DIR="${BACKUP_DIR:-/opt/flota/traccar}"
ONLY_IDS="${ONLY_IDS:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SNIPPET="$HERE/fmc650-status.html"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

docker cp "$CONTAINER:$TARGET" "$work/current.html"

# Backup con fecha; si ya existe uno de este minuto se añaden los segundos
backup="$BACKUP_DIR/index.html.backup-$(date +%Y%m%d-%H%M)"
[ -e "$backup" ] && backup="$backup$(date +%S)"
if [ -e "$backup" ]; then echo "ERROR: $backup ya existe; reintenta en un segundo" >&2; exit 1; fi
cp "$work/current.html" "$backup"
echo "Backup: $backup"

python3 "$HERE/inject.py" insert "$work/current.html" "$work/new.html" "$SNIPPET" "$ONLY_IDS"
chmod 644 "$work/new.html"

docker cp "$work/new.html" "$CONTAINER:$TARGET"

n="$(docker exec "$CONTAINER" grep -c 'BEGIN FMC650-STATUS' "$TARGET" || true)"
if [ "$n" != "1" ]; then echo "ERROR: el contenedor tiene $n bloques; ejecuta rollback.sh" >&2; exit 1; fi
echo "Desplegado en $CONTAINER:$TARGET${ONLY_IDS:+ (solo dispositivos: $ONLY_IDS)}"
echo "Recarga el navegador (Ctrl+F5). Para volver atrás: $HERE/rollback.sh"
