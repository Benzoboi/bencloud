/**
 * Fájlnév-alapú cím- és epizód-felismerés (10.2 alfejezet).
 *
 * A médiakönyvtár szkennelése nem támaszkodhat semmilyen beágyazott
 * metaadatra: a felhasználó tetszőleges forrásból származó fájlokat tölt fel,
 * amelyekben a konténer-szintű címke jellemzően hiányzik vagy megbízhatatlan.
 * Az egyetlen, gyakorlatban következetes információforrás a fájlnév — ezért a
 * felismerés (a Plex/Jellyfin megoldásaihoz hasonlóan) heurisztikus
 * fájlnév-elemzésre épül.
 *
 * A heurisztika természetéből adódóan nem lehet 100%-os; a hibás találatokat a
 * kézi újrapárosítás (10.6 alfejezet) korrigálja.
 */

/** Kiadási jelölők, amelyek sosem részei a tényleges címnek. */
const RELEASE_TAGS = new Set([
  '480p',
  '576p',
  '720p',
  '1080p',
  '1440p',
  '2160p',
  '4k',
  'uhd',
  'hd',
  'sd',
  'bluray',
  'blu-ray',
  'brrip',
  'bdrip',
  'bdremux',
  'remux',
  'webrip',
  'web-dl',
  'webdl',
  'web',
  'hdtv',
  'dvdrip',
  'dvd',
  'dvdscr',
  'hdrip',
  'camrip',
  'cam',
  'ts',
  'tc',
  'r5',
  'vhsrip',
  'x264',
  'x265',
  'h264',
  'h265',
  'h',
  'avc',
  'hevc',
  'xvid',
  'divx',
  'av1',
  '10bit',
  '8bit',
  'hdr',
  'hdr10',
  'dolby',
  'vision',
  'dv',
  'aac',
  'aac2',
  'ac3',
  'eac3',
  'dts',
  'dtshd',
  'truehd',
  'atmos',
  'mp3',
  'flac',
  'dd',
  'ddp',
  '2ch',
  '6ch',
  'proper',
  'repack',
  'internal',
  'limited',
  'festival',
  'complete',
  'extended',
  'uncut',
  'unrated',
  'remastered',
  'theatrical',
  'imax',
  'multi',
  'dual',
  'dubbed',
  'subbed',
  'sub',
  'subs',
  'hun',
  'hungarian',
  'eng',
  'english',
  'ger',
  'fre',
  'spa',
  'ita',
]);

/**
 * Epizód-jelölés mintái, prioritási sorrendben. A `\b` határok tudatosak: e
 * nélkül a `12x34` minta a felbontás-jelölésekre (`1920x1080`) is illeszkedne.
 */
const EPISODE_PATTERNS: RegExp[] = [
  /\bs(\d{1,2})[\s._-]*e(\d{1,3})\b/i,
  /\bseason[\s._-]*(\d{1,2})[\s._-]*episode[\s._-]*(\d{1,3})\b/i,
  /\b(\d{1,2})x(\d{1,3})\b/,
];

const YEAR_PATTERN = /\b(19|20)\d{2}\b/g;

export interface ParsedMovieName {
  title: string;
  /** Négyjegyű évszám szövegként, ha a fájlnév tartalmazott ilyet. */
  year: string | null;
}

export interface ParsedEpisodeName {
  seriesTitle: string;
  season: number;
  episode: number;
}

/** Levágja a kiterjesztést (csak az utolsót, hogy a `film.hu.mkv` alapneve `film.hu` maradjon). */
function stripExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex <= 0 ? fileName : fileName.slice(0, dotIndex);
}

/**
 * A pont/aláhúzás elválasztókat szóközzé alakítja, és eltávolítja a szögletes
 * vagy kerek zárójelbe zárt kiegészítéseket (pl. `[YTS.MX]`, `(1080p)`), amelyek
 * kiadói jelölést hordoznak, nem címet.
 */
function normalizeSeparators(raw: string): string {
  return (
    raw
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\{[^}]*\}/g, ' ')
      // Hangcsatorna-jelölés (5.1, 7.1, 2.0) — még a pont-csere ELŐTT, mert utána
      // két külön tokenre esne szét, és a puszta számokat nem szabad kiadási
      // jelölőként kezelni (különben a "Rocky 5" címből "Rocky" lenne).
      // A `[1-8]` és a lezáró lookahead védi az évszámokat: a "2018.2160p"
      // részletére nem illeszkedik.
      .replace(/[1-8]\.[0-2](?![0-9])/g, ' ')
      .replace(/[._+]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * A címrészből eltávolítja a kiadási jelölőket és az azokat követő minden
 * további tokent. A "követő tokenek" elvetése tudatos: a kiadási jelölők a
 * fájlnév végén, blokkban helyezkednek el, így az első ilyen token megjelenése
 * után már biztosan nem következik címrész (pl. `Cím 1080p x264-GROUP`).
 */
function stripReleaseTags(text: string): string {
  const tokens = text.split(' ').filter((token) => token.length > 0);
  const kept: string[] = [];
  for (const token of tokens) {
    const normalized = token.toLowerCase().replace(/^\(|\)$/g, '');
    if (RELEASE_TAGS.has(normalized)) {
      break;
    }
    kept.push(token);
  }
  return kept.join(' ');
}

/**
 * Biztonsági háló a `stripReleaseTags` köré: ha a szűrés az egész szöveget
 * elvinné (mert a cím maga egy kiadási jelölőnek látszó szóval kezdődik, pl.
 * "Dual Survival"), akkor inkább a szűretlen szöveget adjuk vissza — egy
 * fölösleges tokent tartalmazó cím még kereshető, egy üres cím nem.
 */
function stripReleaseTagsSafe(text: string): string {
  const stripped = stripReleaseTags(text);
  return stripped.trim().length > 0 ? stripped : text;
}

/** A cím végéről lecsípi a maradék elválasztó- és zárójel-karaktereket. */
function tidyTitle(text: string): string {
  return text
    .replace(/[\s\-–—_:(),]+$/g, '')
    .replace(/^[\s\-–—_:(),]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Film fájlnevének elemzése: cím + évszám.
 *
 * Az évszám-keresés az **utolsó** illeszkedést választja, nem az elsőt. Ez
 * azért fontos, mert a cím maga is tartalmazhat évszámnak tűnő számot
 * (`Blade Runner 2049 2017 1080p`): ilyenkor az első találat (2049) a cím
 * része, a második (2017) a tényleges megjelenési év. A kiadási konvenció
 * szerint az évszám mindig a cím *után* áll, így az utolsó illeszkedés
 * választása ezt az esetet is helyesen kezeli.
 */
export function parseMovieName(fileName: string): ParsedMovieName {
  const normalized = normalizeSeparators(stripExtension(fileName));

  const matches = [...normalized.matchAll(YEAR_PATTERN)];
  const lastMatch = matches.length > 0 ? matches[matches.length - 1] : null;

  if (lastMatch?.index !== undefined) {
    const beforeYear = normalized.slice(0, lastMatch.index);
    const title = tidyTitle(stripReleaseTagsSafe(beforeYear));
    // Ha az évszám előtt nem maradt értelmes cím (pl. a fájlnév maga egy évszám,
    // mint a "2012" című filmnél), az évszámot a cím részének tekintjük.
    if (title.length > 0) {
      return { title, year: lastMatch[0] };
    }
  }

  return { title: tidyTitle(stripReleaseTagsSafe(normalized)), year: null };
}

/**
 * Sorozat-epizód fájlnevének elemzése: sorozatcím + évad + epizód sorszám.
 * `null`-t ad vissza, ha a fájlnévben nincs felismerhető epizód-jelölés — a
 * hívó (ScannerService) ilyenkor a fájlt besorolatlanként kezeli.
 */
export function parseEpisodeName(fileName: string): ParsedEpisodeName | null {
  const normalized = normalizeSeparators(stripExtension(fileName));

  for (const pattern of EPISODE_PATTERNS) {
    const match = pattern.exec(normalized);
    if (!match || match.index === undefined) {
      continue;
    }
    const season = Number.parseInt(match[1], 10);
    const episode = Number.parseInt(match[2], 10);
    if (Number.isNaN(season) || Number.isNaN(episode)) {
      continue;
    }

    const beforeMarker = normalized.slice(0, match.index);
    // A sorozatcímből az évszámot is levágjuk (pl. "Doctor Who 2005 S01E01"),
    // mert az OMDb sorozat-keresésénél a puszta cím adja a megbízhatóbb találatot.
    const withoutYear = beforeMarker.replace(YEAR_PATTERN, ' ');
    const seriesTitle = tidyTitle(stripReleaseTagsSafe(withoutYear));
    if (seriesTitle.length === 0) {
      continue;
    }
    return { seriesTitle, season, episode };
  }

  return null;
}
