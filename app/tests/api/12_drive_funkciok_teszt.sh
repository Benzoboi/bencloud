#!/usr/bin/env bash
# Megosztás, öröklődő jogosultság, lomtár, másolás, keresés, rendezés, mappaszín
# API-tesztje (12. fejezet), két egymást nem ismerő felhasználóval.
source "$(dirname "${BASH_SOURCE[0]}")/_kozos.sh"
wait_api

register() {
  local suffix=$RANDOM$RANDOM
  local uname="drv${1}${suffix}"
  local email="drv${1}${suffix}@teszt.hu"
  local token=$(curl -s -X POST $B/auth/register -H "Content-Type: application/json" -d "{\"email\":\"$email\",\"username\":\"$uname\",\"password\":\"Jelszo12345\"}" | js 'd["accessToken"]')
  echo "$uname|$token"
}
mkfolder() { curl -s -X POST $B/folders -H "Authorization: Bearer $2" -H "Content-Type: application/json" -d "{\"name\":\"$1\"}" | js 'd["id"]'; }
mksubfolder() { curl -s -X POST $B/folders -H "Authorization: Bearer $3" -H "Content-Type: application/json" -d "{\"name\":\"$1\",\"parentId\":\"$2\"}" | js 'd["id"]'; }
upload() {
  # $1=folderId $2=token $3=fájlnév — rövid szöveges tartalom a munkaterületről
  printf 'teszt tartalom' > "$WORK/$3"
  curl -s -X POST "$B/folders/$1/files" -H "Authorization: Bearer $2" -F "file=@$WORKW/$3;type=text/plain" | js 'd["id"]'
}

# --- Két felhasználó: Anna a tulajdonos, Béla a megosztás célja ---
IFS='|' read -r ANNA_NAME ANNA_TOKEN <<< "$(register anna)"
IFS='|' read -r BELA_NAME BELA_TOKEN <<< "$(register bela)"
AH="Authorization: Bearer $ANNA_TOKEN"; BH="Authorization: Bearer $BELA_TOKEN"

echo "=== Megosztás és öröklődő jogosultság ==="
ROOT=$(mkfolder "Projekt" "$ANNA_TOKEN")
SUB=$(mksubfolder "Alairt" "$ROOT" "$ANNA_TOKEN")
FILE=$(upload "$SUB" "$ANNA_TOKEN" "szerzodes.txt")

check "Béla kívülállóként nem éri el a mappát" "$(curl -s -o /dev/null -w '%{http_code}' "$B/folders/$ROOT" -H "$BH")" "403"
check "Béla kívülállóként nem éri el az almappa fájlját sem" "$(curl -s -o /dev/null -w '%{http_code}' "$B/files/$FILE" -H "$BH")" "403"

GRANT=$(curl -s -X POST "$B/folders/$ROOT/permissions" -H "$AH" -H "Content-Type: application/json" -d "{\"identifier\":\"$BELA_NAME\",\"accessLevel\":\"VIEW\"}")
check "megosztás felhasználónév alapján" "$(echo "$GRANT" | js '(d["username"], d["accessLevel"])')" "('$BELA_NAME', 'VIEW')"
check "Béla most már eléri a megosztott mappát" "$(curl -s -o /dev/null -w '%{http_code}' "$B/folders/$ROOT" -H "$BH")" "200"
check "Béla eléri a két szinttel lejjebb lévő fájlt is (örökölt jogosultság)" "$(curl -s -o /dev/null -w '%{http_code}' "$B/files/$FILE" -H "$BH")" "200"
check "Béla VIEW-val nem törölheti a fájlt" "$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$B/files/$FILE" -H "$BH")" "403"
check "Béla nem kezelheti a megosztást (csak a tulajdonos)" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/folders/$ROOT/permissions" -H "$BH" -H "Content-Type: application/json" -d "{\"identifier\":\"$ANNA_NAME\",\"accessLevel\":\"EDIT\"}")" "403"

curl -s -o /dev/null -X POST "$B/folders/$ROOT/permissions" -H "$AH" -H "Content-Type: application/json" -d "{\"identifier\":\"$BELA_NAME\",\"accessLevel\":\"EDIT\"}"
NEWSUB=$(curl -s -X POST $B/folders -H "$BH" -H "Content-Type: application/json" -d "{\"name\":\"Bela mappaja\",\"parentId\":\"$SUB\"}")
check "EDIT jogosultsággal Béla almappát hozhat létre a megosztott fán belül" "$(echo "$NEWSUB" | js 'd["name"]')" "Bela mappaja"

SHARED=$(curl -s "$B/shared-with-me" -H "$BH")
check "Megosztva velem lista tartalmazza a mappát Anna nevével" "$(echo "$SHARED" | js '[(f["name"], f["ownerUsername"], f["accessLevel"]) for f in d["folders"]]')" "[('Projekt', '$ANNA_NAME', 'EDIT')]"

curl -s -o /dev/null -X DELETE "$B/folders/$ROOT/permissions/$(curl -s $B/users/lookup?q=$BELA_NAME -H "$AH" | js 'd[0]["id"]')" -H "$AH"
check "megosztás visszavonása után Béla ismét kívülálló" "$(curl -s -o /dev/null -w '%{http_code}' "$B/folders/$ROOT" -H "$BH")" "403"

echo "=== Felhasználó-kereső ==="
LOOKUP=$(curl -s "$B/users/lookup?q=$BELA_NAME" -H "$AH")
check "kereső megtalálja Bélát" "$(echo "$LOOKUP" | js '[u["username"] for u in d]')" "['$BELA_NAME']"
check "kereső nem adja vissza a hívó saját magát" "$(curl -s "$B/users/lookup?q=$ANNA_NAME" -H "$AH" | js '[u["username"] for u in d]')" "[]"

echo "=== Lomtár ==="
TF=$(mkfolder "Lomtar teszt" "$ANNA_TOKEN")
TFILE1=$(upload "$TF" "$ANNA_TOKEN" "egyik.txt")
TFILE2=$(upload "$TF" "$ANNA_TOKEN" "masik.txt")
curl -s -o /dev/null -X DELETE "$B/files/$TFILE1" -H "$AH"
check "törölt fájl eltűnik a mappa tartalmából" "$(curl -s "$B/folders/$TF/contents" -H "$AH" | js 'len(d["files"])')" "1"
TRASH=$(curl -s "$B/trash" -H "$AH")
check "a törölt fájl megjelenik a lomtárban" "$(echo "$TRASH" | js '[f["name"] for f in d["files"]]')" "['egyik.txt']"
curl -s -o /dev/null -X POST "$B/files/$TFILE1/restore" -H "$AH"
check "visszaállítás után újra látszik a mappában" "$(curl -s "$B/folders/$TF/contents" -H "$AH" | js 'len(d["files"])')" "2"
check "visszaállítás után eltűnik a lomtárból" "$(curl -s "$B/trash" -H "$AH" | js 'len(d["files"])')" "0"

check "lomtárban lévő fájl nem törölhető véglegesen közvetlenül" "$(curl -s -X DELETE "$B/files/$TFILE1/permanent" -H "$AH" -w '\n%{http_code}' | tail -1)" "409"
curl -s -o /dev/null -X DELETE "$B/files/$TFILE1" -H "$AH"
curl -s -o /dev/null -X DELETE "$B/files/$TFILE1/permanent" -H "$AH"
check "lomtárból végleg törölt fájl nem kérhető le" "$(curl -s -o /dev/null -w '%{http_code}' "$B/files/$TFILE1" -H "$AH")" "404"

curl -s -o /dev/null -X DELETE "$B/folders/$TF" -H "$AH"
TRASH2=$(curl -s "$B/trash" -H "$AH")
check "mappa törlésekor csak a mappa jelenik meg a lomtárban (a benne lévő fájl nem külön)" "$(echo "$TRASH2" | js '([f["name"] for f in d["folders"]], [f["name"] for f in d["files"]])')" "(['Lomtar teszt'], [])"
curl -s -o /dev/null -X POST "$B/folders/$TF/restore" -H "$AH"
check "mappa visszaállításakor a benne lévő fájl is visszaáll" "$(curl -s "$B/folders/$TF/contents" -H "$AH" | js 'len(d["files"])')" "1"

curl -s -o /dev/null -X DELETE "$B/folders/$TF" -H "$AH"
curl -s -o /dev/null -X DELETE "$B/trash" -H "$AH"
check "lomtár ürítése után minden elem eltűnik" "$(curl -s "$B/trash" -H "$AH" | js '(len(d["folders"]), len(d["files"]))')" "(0, 0)"
check "az ürített mappa véglegesen elérhetetlen" "$(curl -s -o /dev/null -w '%{http_code}' "$B/folders/$TF" -H "$AH")" "404"

echo "=== Másolás ==="
CF=$(mkfolder "Masolas forras" "$ANNA_TOKEN")
CTARGET=$(mkfolder "Masolas cel" "$ANNA_TOKEN")
CFILE=$(upload "$CF" "$ANNA_TOKEN" "dokumentum.txt")
COPIED=$(curl -s -X POST "$B/files/$CFILE/copy" -H "$AH" -H "Content-Type: application/json" -d "{\"folderId\":\"$CTARGET\"}")
check "fájlmásolat neve" "$(echo "$COPIED" | js 'd["name"]')" "dokumentum (másolat).txt"
check "a másolat mérete megegyezik az eredetiével" "$(echo "$COPIED" | js 'd["sizeBytes"]')" "$(curl -s "$B/files/$CFILE" -H "$AH" | js 'd["sizeBytes"]')"
check "az eredeti fájl is megmaradt (a másolás nem áthelyezés)" "$(curl -s -o /dev/null -w '%{http_code}' "$B/files/$CFILE" -H "$AH")" "200"
check "a másolat a cél mappában van" "$(curl -s "$B/folders/$CTARGET/contents" -H "$AH" | js '[f["name"] for f in d["files"]]')" "['dokumentum (másolat).txt']"

mksubfolder "Almappa" "$CF" "$ANNA_TOKEN" > /dev/null
upload "$CF" "$ANNA_TOKEN" "meg-egy.txt" > /dev/null
FOLDER_COPY=$(curl -s -X POST "$B/folders/$CF/copy" -H "$AH" -H "Content-Type: application/json" -d '{}')
check "mappamásolat neve" "$(echo "$FOLDER_COPY" | js 'd["name"]')" "Masolas forras (másolat)"
COPY_ID=$(echo "$FOLDER_COPY" | js 'd["id"]')
COPY_CONTENTS=$(curl -s "$B/folders/$COPY_ID/contents" -H "$AH")
check "a mappamásolat tartalma (2 fájl, 1 almappa) az eredeti nevekkel" "$(echo "$COPY_CONTENTS" | js '(sorted(f["name"] for f in d["files"]), [f["name"] for f in d["folders"]])')" "(['dokumentum.txt', 'meg-egy.txt'], ['Almappa'])"

echo "=== Rendezés ==="
SF=$(mkfolder "Rendezes teszt" "$ANNA_TOKEN")
upload "$SF" "$ANNA_TOKEN" "b.txt" > /dev/null; pause 0.05
upload "$SF" "$ANNA_TOKEN" "a.txt" > /dev/null; pause 0.05
upload "$SF" "$ANNA_TOKEN" "c.txt" > /dev/null
check "név szerint növekvő (alapértelmezett)" "$(curl -s "$B/folders/$SF/contents" -H "$AH" | js '[f["name"] for f in d["files"]]')" "['a.txt', 'b.txt', 'c.txt']"
check "név szerint csökkenő" "$(curl -s "$B/folders/$SF/contents?sortBy=name&sortDir=desc" -H "$AH" | js '[f["name"] for f in d["files"]]')" "['c.txt', 'b.txt', 'a.txt']"
check "létrehozás ideje szerint (feltöltési sorrend)" "$(curl -s "$B/folders/$SF/contents?sortBy=createdAt&sortDir=asc" -H "$AH" | js '[f["name"] for f in d["files"]]')" "['b.txt', 'a.txt', 'c.txt']"

echo "=== Keresés ==="
SEARCH=$(curl -s "$B/search?q=rendezes" -H "$AH")
check "keresés saját mappára névtöredékkel, kis-nagybetű érzéketlenül" "$(echo "$SEARCH" | js '[f["name"] for f in d["folders"]]')" "['Rendezes teszt']"
check "Béla nem talál rá Anna nem megosztott mappájára" "$(curl -s "$B/search?q=rendezes" -H "$BH" | js '[f["name"] for f in d["folders"]]')" "[]"
curl -s -o /dev/null -X POST "$B/folders/$SF/permissions" -H "$AH" -H "Content-Type: application/json" -d "{\"identifier\":\"$BELA_NAME\",\"accessLevel\":\"VIEW\"}"
check "megosztás után Béla keresésben is megtalálja" "$(curl -s "$B/search?q=rendezes" -H "$BH" | js '[f["name"] for f in d["folders"]]')" "['Rendezes teszt']"

echo "=== Mappaszín ==="
COLORED=$(curl -s -X PATCH "$B/folders/$SF" -H "$AH" -H "Content-Type: application/json" -d '{"color":"TEAL"}')
check "mappaszín beállítása" "$(echo "$COLORED" | js 'd["color"]')" "TEAL"
check "érvénytelen szín elutasítva" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$B/folders/$SF" -H "$AH" -H "Content-Type: application/json" -d '{"color":"NEONZOLD"}')" "400"
UNCOLORED=$(curl -s -X PATCH "$B/folders/$SF" -H "$AH" -H "Content-Type: application/json" -d '{"color":null}')
check "mappaszín törlése" "$(echo "$UNCOLORED" | js 'd["color"]')" "None"

echo "=== Takarítás ==="
for id in $ROOT $SUB $CTARGET $CF $SF; do curl -s -o /dev/null -X DELETE "$B/folders/$id" -H "$AH"; curl -s -o /dev/null -X DELETE "$B/folders/$id/permanent" -H "$AH"; done
curl -s -o /dev/null -X DELETE "$B/trash" -H "$AH"
psql_c -tAc "DELETE FROM \"User\" WHERE username LIKE 'drv%'" > /dev/null
for f in szerzodes.txt egyik.txt masik.txt dokumentum.txt meg-egy.txt a.txt b.txt c.txt; do rm -f "$WORK/$f"; done
result
