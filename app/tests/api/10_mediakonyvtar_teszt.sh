#!/usr/bin/env bash
# Médiakönyvtár API-teszt (10. fejezet): szkennelés API-kulcs nélkül és helyi OMDb
# mock-szerverrel, kvóta-optimalizáció, kézi újrapárosítás, borítók életciklusa,
# valamint a lomtár (12. fejezet) és a médiakönyvtár kapcsolata.
#
# A teszt ideiglenesen újraindítja a backendet (kulcs nélkül, majd a mock-szerverrel),
# a végén pedig visszaállítja az app/.env szerinti eredeti beállítást.
source "$(dirname "${BASH_SOURCE[0]}")/_kozos.sh"
MOCK=http://localhost:18765
D="$WORK/vid"
mkdir -p "$D"
DW=$(winpath "$D")

for n in "The.Matrix.1999.1080p.BluRay.x264.mp4" "Blade Runner 2049 2017 2160p.mp4" "Rocky 5 1080p.mp4" \
         "Breaking.Bad.S01E01.1080p.mp4" "Breaking.Bad.S01E02.1080p.mp4" "Breaking.Bad.S02E01.1080p.mp4" \
         "The Office - 3x07 - Branch Closing.mp4"; do
  [ -f "$D/$n" ] || ffmpeg -y -f lavfi -i testsrc=duration=1:size=320x240:rate=10 -pix_fmt yuv420p "$D/$n" -loglevel error
done

MOCK_STARTED=0
start_mock() {
  if curl -s -o /dev/null "$MOCK/_stats"; then return; fi
  python3 "$HERE/omdb_mock.py" > "$WORK/omdb_mock.log" 2>&1 &
  MOCK_STARTED=1
  for _ in $(seq 1 30); do curl -s -o /dev/null "$MOCK/_stats" && return; pause 0.5; done
  echo "Az OMDb mock-szerver nem indult el"; exit 98
}
stop_mock() { if [ "$MOCK_STARTED" = 1 ]; then curl -s -o /dev/null "$MOCK/_shutdown"; fi; }
trap stop_mock EXIT

# A backend újraindítása a megadott OMDb-beállítással; az nginx a régi konténer címét
# gyorsítótárazza (15. fejezet), ezért azt is újra kell indítani.
recreate() {
  (
    cd "$APP" || exit 1
    case "$1" in
      mock) docker compose -f docker-compose.yml -f "$HERE/compose.omdb-mock.yml" up -d --no-build backend ;;
      kulcs-nelkul) docker compose -f docker-compose.yml -f "$HERE/compose.omdb-kulcs-nelkul.yml" up -d --no-build backend ;;
      *) docker compose up -d --no-build backend ;;
    esac
    docker compose restart nginx
  ) >/dev/null 2>&1
  wait_api
}
scan() {
  curl -s -X POST "$B/libraries/$1/scan" -H "$H" >/dev/null
  for _ in $(seq 1 120); do
    S=$(curl -s "$B/libraries/$1/scan" -H "$H"); st=$(echo "$S" | js 'd["state"]')
    if [ "$st" = "DONE" ] || [ "$st" = "FAILED" ]; then echo "$S"; return; fi
    pause 0.5
  done
  echo "$S"
}
counts() { echo "$1" | js '(d["state"], d["total"], d["matched"], d["unmatched"])'; }
field() { curl -s "$B/libraries/$1/titles?pageSize=200" -H "$H" | js "next((str(t[\"$3\"]) for t in d[\"titles\"] if t[\"title\"]==\"$2\"), \"NINCS\")"; }
mock_count() { curl -s "$MOCK/_stats" | js "d[\"by_kind\"].get(\"$1\", 0)"; }
posters() { docker exec app-backend-1 sh -c 'ls /data/storage/posters 2>/dev/null | wc -l' | tr -d ' \r'; }
mkfolder() { curl -s -X POST "$B/folders" -H "$H" -H "Content-Type: application/json" -d "{\"name\":\"$1\"}" | js 'd["id"]'; }
upload() { curl -s -X POST "$B/folders/$1/files" -H "$H" -F "file=@$DW/$2;type=video/mp4" | js 'd["id"]'; }
mklib() { curl -s -X POST "$B/libraries" -H "$H" -H "Content-Type: application/json" -d "{\"name\":\"$1\",\"kind\":\"$2\",\"folderId\":\"$3\"}" | js 'd["id"]'; }
purge_file() { curl -s -o /dev/null -X DELETE "$B/files/$1" -H "$H"; curl -s -o /dev/null -X DELETE "$B/files/$1/permanent" -H "$H"; }
purge_folder() { curl -s -o /dev/null -X DELETE "$B/folders/$1" -H "$H"; curl -s -o /dev/null -X DELETE "$B/folders/$1/permanent" -H "$H"; }

echo "=== A fázis: API-kulcs nélkül (FR-26) ==="
start_mock
recreate kulcs-nelkul
R=$(curl -s -X POST "$B/auth/register" -H "Content-Type: application/json" -d "{\"email\":\"mlib$RANDOM$RANDOM@teszt.hu\",\"username\":\"mlib$RANDOM$RANDOM\",\"password\":\"Jelszo12345\"}")
AT=$(echo "$R" | js 'd["accessToken"]'); H="Authorization: Bearer $AT"
check "a metaadat-szolgáltatás kulcs nélkül nem elérhető" "$(curl -s "$B/metadata/status" -H "$H" | js 'd["available"]')" "False"
FM=$(mkfolder "API Filmek"); FS=$(mkfolder "API Sorozatok")
MATRIX_FILE=$(upload "$FM" "The.Matrix.1999.1080p.BluRay.x264.mp4")
upload "$FM" "Blade Runner 2049 2017 2160p.mp4" >/dev/null; upload "$FM" "Rocky 5 1080p.mp4" >/dev/null
for n in "Breaking.Bad.S01E01.1080p.mp4" "Breaking.Bad.S01E02.1080p.mp4" "Breaking.Bad.S02E01.1080p.mp4"; do upload "$FS" "$n" >/dev/null; done
OFFICE_FILE=$(upload "$FS" "The Office - 3x07 - Branch Closing.mp4")
LM=$(mklib "API filmek" MOVIE "$FM"); LS=$(mklib "API sorozatok" SERIES "$FS")
check "film-szkennelés kulcs nélkül" "$(counts "$(scan "$LM")")" "('DONE', 3, 0, 3)"
check "sorozat-szkennelés kulcs nélkül" "$(counts "$(scan "$LS")")" "('DONE', 4, 0, 4)"
check "The Matrix besorolatlan" "$(field "$LM" 'The Matrix' matchStatus)" "UNMATCHED"
check "Breaking Bad besorolatlan, 3 epizóddal" "$(field "$LS" 'Breaking Bad' matchStatus)/$(field "$LS" 'Breaking Bad' episodeCount)" "UNMATCHED/3"

echo "=== B fázis: kulcs beállítva, helyi OMDb mock ==="
recreate mock
curl -s "$MOCK/_reset" >/dev/null; P0=$(posters)
check "a metaadat-szolgáltatás elérhető" "$(curl -s "$B/metadata/status" -H "$H" | js 'd["available"]')" "True"
check "film-újraszkennelés: 0 új fájl + 3 újrapróbált cím" "$(counts "$(scan "$LM")")" "('DONE', 3, 2, 1)"
check "The Matrix utólag MATCHED" "$(field "$LM" 'The Matrix' matchStatus)" "MATCHED"
check "Blade Runner 2049 borítót kapott" "$(field "$LM" 'Blade Runner 2049' hasPoster)" "True"
check "Rocky 5 besorolatlan marad" "$(field "$LM" 'Rocky 5' matchStatus)" "UNMATCHED"
MT=$(field "$LM" 'The Matrix' id)
check "borító kiszolgálása" "$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "$B/media-titles/$MT/poster" -H "$H")" "200 image/jpeg"
check "adatlap mezői" "$(curl -s "$B/media-titles/$MT" -H "$H" | js '(d["director"], d["genres"], d["imdbRating"], d["year"])')" "('Lana Wachowski, Lilly Wachowski', ['Action', 'Sci-Fi'], 8.7, '1999')"
check "sorozat-újraszkennelés: 2 újrapróbált sorozat" "$(counts "$(scan "$LS")")" "('DONE', 2, 1, 1)"
BT=$(field "$LS" 'Breaking Bad' id)
check "Breaking Bad epizódnevei az évadlistából" "$(curl -s "$B/media-titles/$BT" -H "$H" | js '" | ".join("S%dE%d=%s" % (e["season"], e["episode"], e["name"]) for e in d["episodes"])')" "S1E1=Pilot | S1E2=Cat's in the Bag... | S2E1=Seven Thirty-Seven"
check "kvóta: cím-, évad-, epizód-, borító-hívások" "$(mock_count by_title)/$(mock_count season)/$(mock_count episode)/$(mock_count poster)" "5/2/0/3"
EP=$(curl -s "$B/media-titles/$BT" -H "$H" | js 'd["episodes"][0]["id"]')
check "epizód-leírás igény szerint" "$(curl -s "$B/media-episodes/$EP" -H "$H" | js 'd["plot"]')" "Mock leírás: S1E1."
curl -s "$B/media-episodes/$EP" -H "$H" >/dev/null
check "a leírás másodszorra helyből jön (1 epizód-hívás)" "$(mock_count episode)" "1"

RT=$(field "$LM" 'Rocky 5' id)
check "kézi keresés" "$(curl -s "$B/metadata/search?q=Rocky&kind=movie" -H "$H" | js '[h["imdbId"] for h in d]')" "['tt0100507']"
check "kézi újrapárosítás" "$(curl -s -X PATCH "$B/media-titles/$RT/match" -H "$H" -H "Content-Type: application/json" -d '{"imdbId":"tt0100507"}' | js '(d["title"], d["matchStatus"], d["hasPoster"])')" "('Rocky V', 'MANUAL', True)"
BEFORE=$(mock_count by_title); scan "$LM" >/dev/null
check "MATCHED/MANUAL címet az újraszkennelés nem kérdez le újra" "$(( $(mock_count by_title) - BEFORE ))" "0"
check "Rocky V párosítása megmarad" "$(field "$LM" 'Rocky V' matchStatus)" "MANUAL"

PB=$(posters)
curl -s -o /dev/null -X PATCH "$B/media-titles/$BT/match" -H "$H" -H "Content-Type: application/json" -d '{"imdbId":"tt0903747"}'
check "sorozat újrapárosítása: nevek újratöltve, régi leírás törölve" "$(curl -s "$B/media-titles/$BT" -H "$H" | js '(d["matchStatus"], d["episodes"][0]["name"], d["episodes"][0]["plot"])')" "('MANUAL', 'Pilot', None)"
check "újrapárosításkor a régi borító nem marad árván" "$(posters)" "$PB"

echo "=== C fázis: lomtár és médiakönyvtár (12. fejezet) ==="
curl -s -o /dev/null -X DELETE "$B/files/$OFFICE_FILE" -H "$H"
check "lomtárba helyezett egyetlen epizód sorozata eltűnik a listából" "$(field "$LS" 'The Office' matchStatus)" "NINCS"
curl -s -o /dev/null -X POST "$B/files/$OFFICE_FILE/restore" -H "$H"
check "a fájl visszaállítása után a sorozat visszatér" "$(field "$LS" 'The Office' matchStatus)" "UNMATCHED"
purge_file "$OFFICE_FILE"
scan "$LS" >/dev/null
check "végleges törlés után a következő szkennelés a szellem-sorozat rekordját törli" "$(psql_c -tAc "SELECT count(*) FROM \"MediaTitle\" WHERE \"libraryId\"='$LS' AND title='The Office'" | tr -d ' \r')" "0"

check "borítók a törlések előtt (Matrix, BR, Rocky V, BB)" "$(( $(posters) - P0 ))" "4"
curl -s -o /dev/null -X DELETE "$B/files/$MATRIX_FILE" -H "$H"
check "lomtárba helyezett film eltűnik a filmkönyvtárból" "$(field "$LM" 'The Matrix' matchStatus)" "NINCS"
check "lomtárba helyezéskor a borító megmarad (a fájl visszaállítható)" "$(( $(posters) - P0 ))" "4"
curl -s -o /dev/null -X POST "$B/files/$MATRIX_FILE/restore" -H "$H"
check "visszaállítás után a film újra a könyvtárban van" "$(field "$LM" 'The Matrix' matchStatus)" "MATCHED"
purge_file "$MATRIX_FILE"
check "filmfájl végleges törlése a borítóját is törli" "$(( $(posters) - P0 ))" "3"
purge_folder "$FS"
check "könyvtár-mappa végleges törlése a könyvtár borítóit is törli" "$(( $(posters) - P0 ))" "2"
curl -s -o /dev/null -X DELETE "$B/libraries/$LM" -H "$H"
check "könyvtár törlése: borítók törölve, fájlok megmaradnak" "$(( $(posters) - P0 ))/$(curl -s "$B/folders/$FM/contents" -H "$H" | js 'd["totalFiles"]')" "0/2"

echo "=== Takarítás és a backend visszaállítása ==="
purge_folder "$FM"
psql_c -tAc "DELETE FROM \"User\" WHERE email LIKE 'mlib%@teszt.hu'" >/dev/null
recreate alap
result
