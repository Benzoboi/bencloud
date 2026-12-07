# Az API/integrációs tesztek közös segédfüggvényei (16. fejezet).
# Nem önálló szkript: a tesztek a `source` paranccsal töltik be.
export PYTHONUTF8=1
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$APP/tests/api"
B="${API_BASE:-http://localhost:8080/api}"
FX="$APP/frontend/e2e/fixtures"
WORK="$HERE/.work"
mkdir -p "$WORK"
PASS=0
FAIL=0

# Git Bash alatt a natív Windows-os curl a `-F "file=@..."` útvonalat Windows-formában várja.
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
FXW=$(winpath "$FX")
WORKW=$(winpath "$WORK")

# Közvetlen adatbázis-ellenőrzésekhez: a Compose által indított Postgres-konténer.
env_value() { grep -E "^$1=" "$APP/.env" 2>/dev/null | head -1 | cut -d= -f2- | tr -d '\r'; }
PG_USER=$(env_value POSTGRES_USER)
PG_DB=$(env_value POSTGRES_DB)
psql_c() { docker exec app-postgres-1 psql -U "${PG_USER:-szakdoga}" -d "${PG_DB:-szakdoga}" "$@"; }

check() {
  if [ "$2" = "$3" ]; then
    echo "  OK   $1"; PASS=$((PASS + 1))
  else
    echo "  HIBA $1 -> kapott: [$2] várt: [$3]"; FAIL=$((FAIL + 1))
  fi
}
js() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)"; }
pause() { python3 -c "import time; time.sleep($1)"; }
wait_api() {
  for _ in $(seq 1 120); do
    [ "$(curl -s -o /dev/null -w "%{http_code}" "$B/metadata/status")" = "401" ] && return 0
    pause 1
  done
  echo "A BACKEND NEM VÁLASZOL ($B)"; exit 99
}
result() { echo "=== EREDMÉNY: $PASS sikeres, $FAIL hibás ==="; exit "$FAIL"; }
