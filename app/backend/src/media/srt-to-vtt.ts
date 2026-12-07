/**
 * SRT feliratfájlt WebVTT formátumra alakít — a natív HTML5 `<track>` elem
 * kizárólag WebVTT-t támogat, az SRT-t nem. A két formátum időbélyeg-szintaxisa
 * csak a tizedesjelben tér el (vessző vs. pont), a sorrend/számozás azonos,
 * ezért az átalakítás egyetlen reguláris kifejezéssel és egy fejléc-sorral
 * elvégezhető, külön parser-könyvtár nélkül.
 */
export function srtToVtt(srtContent: string): string {
  const normalized = srtContent
    .replace(/\r\n/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${normalized}`;
}
