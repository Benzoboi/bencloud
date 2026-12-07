#!/usr/bin/env bash
# Az összes API/integrációs teszt futtatása a futó Docker Compose összeállítás ellen
# (16. fejezet). A valódi OMDb-t használó valos_omdb_ellenorzes.sh nem része a sornak.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OSSZ_OK=0
OSSZ_HIBA=0
for t in 10_mediakonyvtar_teszt.sh 10_megosztott_konyvtar_teszt.sh 11_fajlinformaciok_teszt.sh \
         12_drive_funkciok_teszt.sh 13_univerzalis_lejatszas_teszt.sh 14_kontextualis_kereses_teszt.sh; do
  echo "##### $t"
  KIMENET=$(bash "$HERE/$t" 2>&1)
  echo "$KIMENET"
  SOR=$(echo "$KIMENET" | grep -E "^=== EREDMÉNY:" | tail -1)
  OK=$(echo "$SOR" | sed -E 's/.*: ([0-9]+) sikeres.*/\1/')
  HIBA=$(echo "$SOR" | sed -E 's/.*, ([0-9]+) hibás.*/\1/')
  if [ -z "$SOR" ]; then OK=0; HIBA=1; echo "  (a szkript nem jutott el az eredményig)"; fi
  OSSZ_OK=$((OSSZ_OK + OK))
  OSSZ_HIBA=$((OSSZ_HIBA + HIBA))
done
echo "##### ÖSSZESEN: $OSSZ_OK sikeres, $OSSZ_HIBA hibás ($((OSSZ_OK + OSSZ_HIBA)) ellenőrzés)"
exit "$OSSZ_HIBA"
