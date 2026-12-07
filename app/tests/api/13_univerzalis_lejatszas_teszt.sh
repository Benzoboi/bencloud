#!/usr/bin/env bash
# Univerzális lejátszás API-tesztje (13. fejezet): natív, csak átcsomagolást és teljes
# újrakódolást igénylő videó, sérült fájl, valamint tekerés az újrakódolt kimeneten.
source "$(dirname "${BASH_SOURCE[0]}")/_kozos.sh"
wait_api

SUFFIX=$(date +%s%N)
TOKEN=$(curl -s -X POST "$B/auth/register" -H "Content-Type: application/json" \
  -d "{\"email\":\"playback${SUFFIX}@teszt.hu\",\"username\":\"playback${SUFFIX}\",\"password\":\"Jelszo12345\"}" | js 'd["accessToken"]')
AUTH="Authorization: Bearer $TOKEN"
FOLDER_ID=$(curl -s -X POST "$B/folders" -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"name":"univerzalis lejatszas teszt"}' | js 'd["id"]')

upload() { curl -s -X POST "$B/folders/$FOLDER_ID/files" -H "$AUTH" -F "file=@$1;type=$2;filename=$3" | js 'd["id"]'; }
playback() { curl -s "$B/media/$1/tracks" -H "$AUTH" | js 'd["playback"]' 2>/dev/null; }
poll_playback() {
  local status=""
  for _ in $(seq 1 "$2"); do
    status=$(playback "$1")
    [ "$status" != "processing" ] && break
    sleep 1
  done
  echo "$status"
}
served_codec() {
  curl -s "$B/media/$1/stream" -H "$AUTH" -o "$WORK/stream-$1.mp4"
  ffprobe -v error -select_streams v:0 -show_entries stream=codec_name -of csv=p=0 "$WORK/stream-$1.mp4" | tr -d '\r'
  rm -f "$WORK/stream-$1.mp4"
}

echo "=== 1. Natívan lejátszható MP4: azonnal ready ==="
MP4_ID=$(upload "$FXW/rovid-video.mp4" video/mp4 rovid-video.mp4)
check "natívan lejátszható .mp4 -> azonnal ready" "$(playback "$MP4_ID")" "ready"

echo "=== 2. .mov (H.264/AAC): gyors átcsomagolás ==="
MOV_ID=$(upload "$FXW/regi-kamera.mov" video/quicktime regi-kamera.mov)
check ".mov (H.264/AAC) -> feldolgozás után ready" "$(poll_playback "$MOV_ID" 8)" "ready"
check ".mov átcsomagolás után a kiszolgált videó H.264" "$(served_codec "$MOV_ID")" "h264"

echo "=== 3. .avi (MPEG-4/MP3): teljes újrakódolás ==="
AVI_ID=$(upload "$FXW/retro-video.avi" video/x-msvideo retro-video.avi)
check ".avi (MPEG-4/MP3) -> feldolgozás után ready" "$(poll_playback "$AVI_ID" 10)" "ready"
check ".avi újrakódolás után a kiszolgált videó H.264" "$(served_codec "$AVI_ID")" "h264"

echo "=== 4. Sérült fájl: unsupported ==="
echo "nem valodi video" > "$WORK/garbage-univ-test.flv"
GARBAGE_ID=$(upload "$WORKW/garbage-univ-test.flv" video/x-flv garbage.flv)
check "sérült/olvashatatlan fájl -> unsupported" "$(poll_playback "$GARBAGE_ID" 6)" "unsupported"
rm -f "$WORK/garbage-univ-test.flv"

echo "=== 5. Tekerés (range-request) az újrakódolt kimeneten ==="
check "range-request (206) az újrakódolt kimeneten" "$(curl -s -o /dev/null -w "%{http_code}" "$B/media/$AVI_ID/stream" -H "$AUTH" -H "Range: bytes=0-999")" "206"

echo "=== Takarítás ==="
curl -s -o /dev/null -X DELETE "$B/folders/$FOLDER_ID" -H "$AUTH"
curl -s -o /dev/null -X DELETE "$B/folders/$FOLDER_ID/permanent" -H "$AUTH"
psql_c -tAc "DELETE FROM \"User\" WHERE email LIKE 'playback%@teszt.hu'" >/dev/null
result
