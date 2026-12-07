#!/usr/bin/env bash
# Megosztott mappa mint médiakönyvtár (10. fejezet, a 12. fejezet megosztása után):
# a kijelölés a közvetlen és az örökölt jogosultságot is figyelembe veszi.
source "$(dirname "${BASH_SOURCE[0]}")/_kozos.sh"
wait_api

SUFFIX=$(date +%s%N)
register() { curl -s -X POST "$B/auth/register" -H "Content-Type: application/json" -d "{\"email\":\"$1-lib-${SUFFIX}@teszt.hu\",\"username\":\"$1lib${SUFFIX}\",\"password\":\"Jelszo12345\"}" | js 'd["accessToken"]'; }
ANNA_TOKEN=$(register anna); BELA_TOKEN=$(register bela); CARL_TOKEN=$(register carl)
BELA_USER="belalib${SUFFIX}"
ANNA="Authorization: Bearer $ANNA_TOKEN"; BELA="Authorization: Bearer $BELA_TOKEN"; CARL="Authorization: Bearer $CARL_TOKEN"
mklib_code() { curl -s -o /dev/null -w "%{http_code}" -X POST "$B/libraries" -H "$1" -H "Content-Type: application/json" -d "{\"name\":\"Teszt\",\"kind\":\"MOVIE\",\"folderId\":\"$FOLDER_ID\"}"; }

FOLDER_ID=$(curl -s -X POST "$B/folders" -H "$ANNA" -H "Content-Type: application/json" -d '{"name":"Anna filmjei"}' | js 'd["id"]')

check "megosztás előtt Béla nem jelölheti ki könyvtárnak (403)" "$(mklib_code "$BELA")" "403"
check "Anna megosztja Bélával, VIEW szinten" "$(curl -s -o /dev/null -w "%{http_code}" -X POST "$B/folders/$FOLDER_ID/permissions" -H "$ANNA" -H "Content-Type: application/json" -d "{\"identifier\":\"$BELA_USER\",\"accessLevel\":\"VIEW\"}")" "201"

LIB_ID=$(curl -s -X POST "$B/libraries" -H "$BELA" -H "Content-Type: application/json" -d "{\"name\":\"Anna filmjei nálam\",\"kind\":\"MOVIE\",\"folderId\":\"$FOLDER_ID\"}" | js 'd["id"]' 2>/dev/null)
check "megosztás után Béla kijelölheti könyvtárnak" "$([ -n "$LIB_ID" ] && echo igen || echo nem)" "igen"
check "a könyvtár Béla listájában szerepel" "$(curl -s "$B/libraries" -H "$BELA" | js "any(l['id'] == '$LIB_ID' for l in d)")" "True"
check "a könyvtár Anna listájában nem szerepel (személyes index)" "$(curl -s "$B/libraries" -H "$ANNA" | js "any(l['id'] == '$LIB_ID' for l in d)")" "False"
check "Béla elindíthatja a szkennelést (202 Accepted)" "$(curl -s -o /dev/null -w "%{http_code}" -X POST "$B/libraries/$LIB_ID/scan" -H "$BELA")" "202"
check "megosztás nélküli harmadik fél nem jelölheti ki (403)" "$(mklib_code "$CARL")" "403"

echo "=== Takarítás ==="
pause 1
curl -s -o /dev/null -X DELETE "$B/libraries/$LIB_ID" -H "$BELA"
curl -s -o /dev/null -X DELETE "$B/folders/$FOLDER_ID" -H "$ANNA"
curl -s -o /dev/null -X DELETE "$B/folders/$FOLDER_ID/permanent" -H "$ANNA"
psql_c -tAc "DELETE FROM \"User\" WHERE email LIKE '%-lib-${SUFFIX}@teszt.hu'" >/dev/null
result
