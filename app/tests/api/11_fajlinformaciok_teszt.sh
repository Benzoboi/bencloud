#!/usr/bin/env bash
# A fájl- és mappainformációs végpontok API-tesztje (11. fejezet).
source "$(dirname "${BASH_SOURCE[0]}")/_kozos.sh"
register() { curl -s -X POST "$B/auth/register" -H "Content-Type: application/json" -d "{\"email\":\"details$RANDOM$RANDOM@teszt.hu\",\"username\":\"details$RANDOM$RANDOM\",\"password\":\"Jelszo12345\"}" | js 'd["accessToken"]'; }
wait_api

AT=$(register); H="Authorization: Bearer $AT"
# Ékezetes név UTF-8 fájlból: a Windows-os curl a parancssori argumentumot a konzol kódlapján adná át.
printf '%s' '{"name":"Szülő"}' > "$WORK/szulo.json"
P=$(curl -s -X POST "$B/folders" -H "$H" -H "Content-Type: application/json; charset=utf-8" --data-binary "@$WORKW/szulo.json" | js 'd["id"]')
C=$(curl -s -X POST "$B/folders" -H "$H" -H "Content-Type: application/json" -d "{\"name\":\"Gyerek\",\"parentId\":\"$P\"}" | js 'd["id"]')
IMG=$(curl -s -X POST "$B/folders/$C/files" -H "$H" -F "file=@$FXW/nyaralas-balaton.jpg;type=image/jpeg" | js 'd["id"]')
VID=$(curl -s -X POST "$B/folders/$C/files" -H "$H" -F "file=@$FXW/rovid-video.mp4;type=video/mp4" | js 'd["id"]')
TXT=$(curl -s -X POST "$B/folders/$P/files" -H "$H" -F "file=@$FXW/jegyzet.txt;type=text/plain" | js 'd["id"]')

for _ in $(seq 1 60); do
  T=$(curl -s "$B/folders/$C/contents" -H "$H" | js 'all(f["thumbnailKey"] for f in d["files"])')
  [ "$T" = "True" ] && break
  pause 0.5
done
check "a háttérben elkészültek a miniatűrök" "$T" "True"

echo "=== Kép ==="
D=$(curl -s "$B/files/$IMG/details" -H "$H")
check "típus és kiterjesztés" "$(echo "$D" | js '(d["kind"], d["extension"], d["typeLabel"], d["mimeType"])')" "('image', 'jpg', 'JPG-kép', 'image/jpeg')"
check "felbontás" "$(echo "$D" | js '(d["media"]["width"], d["media"]["height"])')" "(800, 600)"
check "EXIF: fényképezőgép és felvételi idő (időzóna nélkül)" "$(echo "$D" | js '(d["photo"]["cameraMake"], d["photo"]["cameraModel"], d["photo"]["takenAt"])')" "('Canon', 'Canon EOS R6', '2024-07-15T14:32:10')"
check "hely: teljes útvonal a gyökértől, ékezetes névvel" "$(echo "$D" | js '[s["name"] for s in d["location"]]')" "['Szülő', 'Gyerek']"
check "a miniatűr-generálás nem módosította az updatedAt-et" "$(echo "$D" | js 'd["createdAt"] == d["updatedAt"]')" "True"

echo "=== Videó ==="
D=$(curl -s "$B/files/$VID/details" -H "$H")
check "videó technikai adatai" "$(echo "$D" | js '(d["typeLabel"], d["media"]["width"], d["media"]["height"], d["media"]["videoCodec"], d["media"]["audioCodec"], d["media"]["frameRate"], d["media"]["audioTrackCount"], round(float(d["media"]["durationSeconds"]), 1))')" "('MP4-videó', 640, 360, 'h264', 'aac', 25, 1, 2.0)"
check "videónál nincs fényképezési adat" "$(echo "$D" | js 'd["photo"]')" "None"
check "a hangsáv-detektálás sem módosította az updatedAt-et" "$(echo "$D" | js 'd["createdAt"] == d["updatedAt"]')" "True"

echo "=== Szövegfájl ==="
D=$(curl -s "$B/files/$TXT/details" -H "$H")
check "szövegfájl: nincs technikai adat" "$(echo "$D" | js '(d["kind"], d["typeLabel"], d["media"], [s["name"] for s in d["location"]])')" "('text', 'TXT-szövegfájl', None, ['Szülő'])"

echo "=== Mappák ==="
EXPECTED_SIZE=$(( $(stat -c %s "$FX/nyaralas-balaton.jpg") + $(stat -c %s "$FX/rovid-video.mp4") + $(stat -c %s "$FX/jegyzet.txt") ))
D=$(curl -s "$B/folders/$P/details" -H "$H")
check "szülőmappa: rekurzív összesítés" "$(echo "$D" | js '(d["subfolderCount"], d["fileCount"], d["totalSizeBytes"], d["location"])')" "(1, 3, '$EXPECTED_SIZE', [])"
D=$(curl -s "$B/folders/$C/details" -H "$H")
check "gyerekmappa: saját tartalom és a szülő útvonala" "$(echo "$D" | js '(d["subfolderCount"], d["fileCount"], [s["name"] for s in d["location"]])')" "(0, 2, ['Szülő'])"

echo "=== Jogosultság és hibautak ==="
AT2=$(register)
check "idegen felhasználó a fájl adatait nem kérheti le" "$(curl -s -o /dev/null -w '%{http_code}' "$B/files/$IMG/details" -H "Authorization: Bearer $AT2")" "403"
check "idegen felhasználó a mappa adatait nem kérheti le" "$(curl -s -o /dev/null -w '%{http_code}' "$B/folders/$P/details" -H "Authorization: Bearer $AT2")" "403"
check "hitelesítés nélkül nem érhető el" "$(curl -s -o /dev/null -w '%{http_code}' "$B/files/$IMG/details")" "401"
check "nem létező fájl" "$(curl -s -o /dev/null -w '%{http_code}' "$B/files/00000000-0000-0000-0000-000000000000/details" -H "$H")" "404"

echo "=== Válaszidő (tájékoztató mérés, 10 kérés átlaga) ==="
for kind in kep:$IMG video:$VID szoveg:$TXT; do
  name=${kind%%:*}; id=${kind#*:}
  total=0
  for _ in $(seq 1 10); do
    t=$(curl -s -o /dev/null -w "%{time_total}" "$B/files/$id/details" -H "$H")
    total=$(python3 -c "print($total + $t)")
  done
  echo "  $name: $(python3 -c "print(round($total / 10 * 1000))") ms"
done

echo "=== Takarítás ==="
curl -s -o /dev/null -X DELETE "$B/folders/$P" -H "$H"
curl -s -o /dev/null -X DELETE "$B/folders/$P/permanent" -H "$H"
psql_c -tAc "DELETE FROM \"User\" WHERE email LIKE 'details%@teszt.hu'" >/dev/null
rm -f "$WORK/szulo.json"
result
