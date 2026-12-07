// A böngészős tesztek adatainak előállítása (11.9 alfejezet).
//
// Futtatás a frontend mappából: `node e2e/fixtures/generate.mjs`
// Szükséges hozzá a backend telepített függőségei közül a `sharp`, valamint az
// `ffmpeg` parancs. A generált fájlok a tárolóba kerülnek, hogy a tesztek
// futtatásához ezekre már ne legyen szükség.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const requireFromBackend = createRequire(path.join(here, "../../../backend/package.json"));
const sharp = requireFromBackend("sharp");

/** Egyszerű, vektoros tájkép: a rácsban és a képernyőképeken valódi fotónak hat, mégis néhány KB-os. */
function landscape({ top, bottom, sun, near, far }) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${top}"/>
      <stop offset="1" stop-color="${bottom}"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="1200" fill="url(#sky)"/>
  <circle cx="1130" cy="430" r="130" fill="${sun}" opacity="0.92"/>
  <path d="M0 820 C 300 660 540 760 820 690 S 1320 600 1600 720 V1200 H0 Z" fill="${far}"/>
  <path d="M0 950 C 360 860 660 950 960 890 S 1420 850 1600 910 V1200 H0 Z" fill="${near}"/>
</svg>`);
}

const photos = [
  {
    name: "nyaralas-balaton.jpg",
    colors: { top: "#f97316", bottom: "#fde68a", sun: "#fff7ed", far: "#0e7490", near: "#155e75" },
    exif: {
      IFD0: { Make: "Canon", Model: "Canon EOS R6" },
      IFD2: { DateTimeOriginal: "2024:07:15 14:32:10" },
    },
  },
  { name: "tengerpart.jpg", colors: { top: "#38bdf8", bottom: "#e0f2fe", sun: "#fefce8", far: "#0284c7", near: "#fcd34d" } },
  { name: "hegyek.jpg", colors: { top: "#6366f1", bottom: "#c7d2fe", sun: "#eef2ff", far: "#475569", near: "#166534" } },
  { name: "varos-ejjel.jpg", colors: { top: "#0f172a", bottom: "#4c1d95", sun: "#fde047", far: "#1e1b4b", near: "#020617" } },
];

for (const photo of photos) {
  let image = sharp(landscape(photo.colors)).resize(800, 600, { fit: "cover" }).jpeg({ quality: 84 });
  if (photo.exif) image = image.withExif(photo.exif);
  await image.toFile(path.join(here, photo.name));
}

execFileSync("ffmpeg", [
  "-y",
  "-loglevel", "error",
  "-f", "lavfi", "-i", "testsrc2=duration=2:size=640x360:rate=25",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
  "-c:v", "libx264", "-pix_fmt", "yuv420p",
  "-c:a", "aac",
  "-shortest",
  path.join(here, "rovid-video.mp4"),
]);

// Univerzális lejátszás (13. fejezet) tesztadatai: egy már böngészőkompatibilis
// kodekű, csak "rossz" tárolóba (.mov) csomagolt videó a gyors remux-úthoz, és egy valóban
// inkompatibilis kodekű (MPEG-4/MP3, .avi) videó a teljes újrakódolás-úthoz.
execFileSync("ffmpeg", [
  "-y",
  "-loglevel", "error",
  "-f", "lavfi", "-i", "testsrc2=duration=2:size=640x360:rate=25",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
  "-c:v", "libx264", "-pix_fmt", "yuv420p",
  "-c:a", "aac",
  "-shortest",
  path.join(here, "regi-kamera.mov"),
]);

execFileSync("ffmpeg", [
  "-y",
  "-loglevel", "error",
  "-f", "lavfi", "-i", "testsrc2=duration=2:size=640x360:rate=25",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
  "-c:v", "mpeg4", "-vtag", "DIVX",
  "-c:a", "mp3",
  "-shortest",
  path.join(here, "retro-video.avi"),
]);

// Nagyobb felbontású/hosszabb változat, kifejezetten a böngészős teszthez: a teljes
// újrakódolás így néhány másodpercig ténylegesen tart, megbízhatóan elkapható az
// "Átalakítás lejátszáshoz…" állapot, nem csak egy villanásnyi pillanat.
execFileSync("ffmpeg", [
  "-y",
  "-loglevel", "error",
  "-f", "lavfi", "-i", "testsrc2=duration=12:size=1920x1080:rate=25",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=12",
  "-c:v", "mpeg4", "-vtag", "DIVX",
  "-c:a", "mp3",
  "-shortest",
  path.join(here, "retro-video-nagy.avi"),
]);

writeFileSync(path.join(here, "jegyzet.txt"), "Bevásárlólista: kenyér, tej, alma.\n", "utf-8");

console.log("A tesztadatok elkészültek:", here);
