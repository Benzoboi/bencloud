#!/usr/bin/env bash
# Kontextuális keresés API-tesztje (14. fejezet): Galéria névtöredék- és felvételi
# dátumtartomány-szűrő, a Fájlok keresőjének találatai, Filmek cím- és műfajszűrő.
source "$(dirname "${BASH_SOURCE[0]}")/_kozos.sh"
wait_api

SUFFIX=$(date +%s%N)
TOKEN=$(curl -s -X POST "$B/auth/register" -H "Content-Type: application/json" -d "{\"email\":\"kereses-${SUFFIX}@teszt.hu\",\"username\":\"keresesuser${SUFFIX}\",\"password\":\"Jelszo12345\"}" | js 'd["accessToken"]')
AUTH="Authorization: Bearer $TOKEN"
total() { curl -s "$B/files?type=image&$1" -H "$AUTH" | js 'd["total"]'; }

echo "=== Galéria: névtöredék és felvételi dátumtartomány (File.takenAt) ==="
FOLDER_ID=$(curl -s -X POST "$B/folders" -H "$AUTH" -H "Content-Type: application/json" -d '{"name":"Kereses teszt"}' | js 'd["id"]')
FILE_ID=$(curl -s -X POST "$B/folders/$FOLDER_ID/files" -H "$AUTH" -F "file=@$FXW/nyaralas-balaton.jpg;type=image/jpeg" | js 'd["id"]' 2>/dev/null)
check "kép feltöltése sikeres" "$([ -n "$FILE_ID" ] && echo igen || echo nem)" "igen"

# A felvételi idő a feltöltés után, háttérben töltődik ki.
TAKEN=""
for _ in $(seq 1 20); do
  TAKEN=$(total "takenFrom=2024-07-01&takenTo=2024-07-31")
  [ "$TAKEN" = "1" ] && break
  pause 0.5
done
check "az EXIF dátumtartomány-szűrő megtalálja (2024-07-01..2024-07-31)" "$TAKEN" "1"
check "dátumtartományon kívül nincs találat" "$(total "takenFrom=2020-01-01&takenTo=2020-01-31")" "0"
check "névtöredék-szűrő (q=balaton) megtalálja" "$(total "q=balaton")" "1"

curl -s -X POST "$B/folders/$FOLDER_ID/files" -H "$AUTH" -F "file=@$FXW/hegyek.jpg;type=image/jpeg" > /dev/null
TODAY=$(date -u +%Y-%m-%d)
check "EXIF nélküli kép a feltöltés dátumára esik vissza" "$(total "takenFrom=$TODAY&takenTo=$TODAY")" "1"

echo "=== Fájlok: keresőmező, a találatban a tartalmazó mappa ==="
check "a keresés megtalálja a mappát" "$(curl -s "$B/search?q=Kereses" -H "$AUTH" | js 'd["folders"][0]["id"]' 2>/dev/null)" "$FOLDER_ID"
check "a fájltalálat tartalmazza a folderId-t" "$(curl -s "$B/search?q=nyaralas" -H "$AUTH" | js 'd["files"][0]["folderId"]' 2>/dev/null)" "$FOLDER_ID"

echo "=== Filmek: cím- és műfajszűrő, műfaj-lehetőséglista ==="
# A metaadatot közvetlen SQL-lel hozzuk létre, hogy a teszt ne függjön a külső OMDb-től.
GENRE_FOLDER_ID=$(curl -s -X POST "$B/folders" -H "$AUTH" -H "Content-Type: application/json" -d '{"name":"Genre teszt"}' | js 'd["id"]')
LIB_ID=$(curl -s -X POST "$B/libraries" -H "$AUTH" -H "Content-Type: application/json" -d "{\"name\":\"Genre lib\",\"kind\":\"MOVIE\",\"folderId\":\"$GENRE_FOLDER_ID\"}" | js 'd["id"]')
VIDEO_A=$(curl -s -X POST "$B/folders/$GENRE_FOLDER_ID/files" -H "$AUTH" -F "file=@$FXW/rovid-video.mp4;type=video/mp4;filename=akciofilm.mp4" | js 'd["id"]')
VIDEO_B=$(curl -s -X POST "$B/folders/$GENRE_FOLDER_ID/files" -H "$AUTH" -F "file=@$FXW/rovid-video.mp4;type=video/mp4;filename=vigjatek.mp4" | js 'd["id"]')
psql_c -q -c "
INSERT INTO \"MediaTitle\" (id, \"libraryId\", kind, \"fileId\", title, \"parsedTitle\", genres, \"matchStatus\", \"createdAt\", \"updatedAt\")
VALUES
  (gen_random_uuid(), '$LIB_ID', 'MOVIE', '$VIDEO_A', 'Akciofilm Teszt', 'akciofilm teszt', ARRAY['Action','Thriller'], 'MATCHED', now(), now()),
  (gen_random_uuid(), '$LIB_ID', 'MOVIE', '$VIDEO_B', 'Vigjatek Teszt', 'vigjatek teszt', ARRAY['Comedy'], 'MATCHED', now(), now());
" > /dev/null
check "a műfajlista rendezett, és a könyvtár tartalmát tükrözi" "$(curl -s "$B/libraries/$LIB_ID/genres" -H "$AUTH")" '["Action","Comedy","Thriller"]'
check "cím-szűrő (q=akciofilm) egyetlen találatot ad" "$(curl -s "$B/libraries/$LIB_ID/titles?q=akciofilm" -H "$AUTH" | js 'd["total"]')" "1"
check "műfaj-szűrő (genre=Comedy) a megfelelő címet adja" "$(curl -s "$B/libraries/$LIB_ID/titles?genre=Comedy" -H "$AUTH" | js 'd["titles"][0]["title"]' 2>/dev/null)" "Vigjatek Teszt"

echo "=== Takarítás ==="
curl -s -o /dev/null -X DELETE "$B/libraries/$LIB_ID" -H "$AUTH"
for id in "$FOLDER_ID" "$GENRE_FOLDER_ID"; do
  curl -s -o /dev/null -X DELETE "$B/folders/$id" -H "$AUTH"
  curl -s -o /dev/null -X DELETE "$B/folders/$id/permanent" -H "$AUTH"
done
psql_c -tAc "DELETE FROM \"User\" WHERE email LIKE 'kereses-%@teszt.hu'" >/dev/null
result
