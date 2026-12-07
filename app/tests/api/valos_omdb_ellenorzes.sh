#!/usr/bin/env bash
# Egyszeri, kézi ellenőrzés a VALÓDI OMDb-szolgáltatással (10. fejezet).
# Nem része a futtat_mind.sh-nak: a backendnek az app/.env-ben beállított OMDb-kulccsal
# kell futnia, és a futás kb. 12 kérést használ a napi 1000-es keretből.
# Nem pass/fail teszt: a felismerés eredményét listázza ki.
source "$(dirname "${BASH_SOURCE[0]}")/_kozos.sh"
wait_api
D="$WORK/valos"
mkdir -p "$D"
DW=$(winpath "$D")
for n in "Inception.2010.1080p.BluRay.x264.mp4" "The.Matrix.1999.1080p.mp4" "Blade Runner 2049 2017 2160p.mp4" "Rocky 5 1080p.mp4" \
         "Breaking.Bad.S01E01.1080p.mp4" "Breaking.Bad.S01E02.1080p.mp4" "The Office - 3x07 - Branch Closing.mp4"; do
  [ -f "$D/$n" ] || ffmpeg -y -f lavfi -i testsrc=duration=1:size=320x240:rate=10 -pix_fmt yuv420p "$D/$n" -loglevel error
done

scan() { curl -s -X POST "$B/libraries/$1/scan" -H "$H" >/dev/null; for _ in $(seq 1 240); do S=$(curl -s "$B/libraries/$1/scan" -H "$H"); st=$(echo "$S" | js 'd["state"]'); if [ "$st" = "DONE" ] || [ "$st" = "FAILED" ]; then echo "$S"; return; fi; pause 0.5; done; echo "$S"; }
mkfolder() { curl -s -X POST "$B/folders" -H "$H" -H "Content-Type: application/json" -d "{\"name\":\"$1\"}" | js 'd["id"]'; }
upload() { curl -s -X POST "$B/folders/$1/files" -H "$H" -F "file=@$DW/$2;type=video/mp4" | js 'd["id"]'; }
mklib() { curl -s -X POST "$B/libraries" -H "$H" -H "Content-Type: application/json" -d "{\"name\":\"$1\",\"kind\":\"$2\",\"folderId\":\"$3\"}" | js 'd["id"]'; }

R=$(curl -s -X POST "$B/auth/register" -H "Content-Type: application/json" -d "{\"email\":\"omdbvalos$RANDOM@teszt.hu\",\"username\":\"omdbvalos$RANDOM\",\"password\":\"Jelszo12345\"}")
AT=$(echo "$R" | js 'd["accessToken"]'); H="Authorization: Bearer $AT"
echo "metadata/status: $(curl -s "$B/metadata/status" -H "$H")"

FM=$(mkfolder "Valos Filmek"); FS=$(mkfolder "Valos Sorozatok")
for n in "Inception.2010.1080p.BluRay.x264.mp4" "The.Matrix.1999.1080p.mp4" "Blade Runner 2049 2017 2160p.mp4" "Rocky 5 1080p.mp4"; do upload "$FM" "$n" >/dev/null; done
for n in "Breaking.Bad.S01E01.1080p.mp4" "Breaking.Bad.S01E02.1080p.mp4" "The Office - 3x07 - Branch Closing.mp4"; do upload "$FS" "$n" >/dev/null; done
LM=$(mklib "Valos filmek" MOVIE "$FM"); LS=$(mklib "Valos sorozatok" SERIES "$FS")

echo "=== Filmek szkennelése ==="
scan "$LM"
curl -s "$B/libraries/$LM/titles" -H "$H" | js '"\n".join("  %-22s | ev=%-5s | %-9s | poszter=%s | imdb=%s" % (t["title"], t["year"], t["matchStatus"], t["hasPoster"], t["imdbRating"]) for t in d["titles"])'

echo "=== Sorozatok szkennelése ==="
scan "$LS"
curl -s "$B/libraries/$LS/titles" -H "$H" | js '"\n".join("  %-22s | ev=%-9s | %-9s | epizod=%s" % (t["title"], t["year"], t["matchStatus"], t["episodeCount"]) for t in d["titles"])'

echo "=== Kézi újrapárosítás: Rocky 5 -> Rocky V ==="
RT=$(curl -s "$B/libraries/$LM/titles" -H "$H" | js 'next((t["id"] for t in d["titles"] if t["title"].startswith("Rocky")), "")')
RV=$(curl -s "$B/metadata/search?q=Rocky&kind=movie" -H "$H" | js 'next((h["imdbId"] for h in d if h["title"]=="Rocky V"), "")')
if [ -n "$RV" ]; then
  echo "  $(curl -s -X PATCH "$B/media-titles/$RT/match" -H "$H" -H "Content-Type: application/json" -d "{\"imdbId\":\"$RV\"}" | js '"%s / %s / ev=%s / poszter=%s" % (d["title"], d["matchStatus"], d["year"], d["hasPoster"])')"
else
  echo "  a Rocky V nincs a keresési találatok között"
fi

echo "=== Takarítás ==="
for id in "$FM" "$FS"; do
  curl -s -o /dev/null -X DELETE "$B/folders/$id" -H "$H"
  curl -s -o /dev/null -X DELETE "$B/folders/$id/permanent" -H "$H"
done
psql_c -tAc "DELETE FROM \"User\" WHERE email LIKE 'omdbvalos%@teszt.hu'" >/dev/null
