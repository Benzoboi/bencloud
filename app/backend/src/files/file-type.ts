/**
 * Fájltípus-leírás a fájlinformációs panelhez (11.3 alfejezet).
 *
 * A `File.mimeType` a feltöltéskor a böngésző által küldött Content-Type. Ez
 * képeknél és a gyakori videó- és hangformátumoknál megbízható, számos más
 * típusnál (pl. `.mkv`, `.srt`, `.heic`) viszont a böngészők a semmitmondó
 * `application/octet-stream` értéket küldik. A besorolás ezért a médiatípusoknál
 * a MIME-típusra, minden más esetben elsődlegesen a kiterjesztésre támaszkodik.
 */

export type FileKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'subtitle'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'archive'
  | 'text'
  | 'other';

export interface FileTypeInfo {
  /** Kisbetűs kiterjesztés pont nélkül, vagy `null`, ha a névnek nincs érvényes kiterjesztése. */
  extension: string | null;
  kind: FileKind;
  /** Magyar nyelvű, emberi olvasatú típusnév, pl. "JPG-kép", "MKV-videó". */
  typeLabel: string;
}

/**
 * Szándékosan `Map`, nem objektumliterál: egy `file.constructor` nevű fájl
 * kiterjesztése egy sima objektumon a prototípus-lánc `constructor`
 * függvényét adná vissza.
 */
const KIND_BY_EXTENSION = new Map<string, FileKind>([
  ...[
    'jpg',
    'jpeg',
    'png',
    'gif',
    'webp',
    'heic',
    'heif',
    'avif',
    'bmp',
    'tif',
    'tiff',
    'svg',
  ].map((ext) => [ext, 'image'] as const),
  ...['mp4', 'mkv', 'mov', 'avi', 'webm', 'm4v', 'wmv', 'mpg', 'mpeg'].map(
    (ext) => [ext, 'video'] as const,
  ),
  ...['mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'opus'].map(
    (ext) => [ext, 'audio'] as const,
  ),
  ...['srt', 'vtt', 'ass'].map((ext) => [ext, 'subtitle'] as const),
  ...['pdf', 'doc', 'docx', 'odt', 'rtf'].map(
    (ext) => [ext, 'document'] as const,
  ),
  ...['xls', 'xlsx', 'ods', 'csv'].map((ext) => [ext, 'spreadsheet'] as const),
  ...['ppt', 'pptx', 'odp'].map((ext) => [ext, 'presentation'] as const),
  ...['zip', 'rar', '7z', 'tar', 'gz'].map((ext) => [ext, 'archive'] as const),
  ...['txt', 'md', 'json', 'xml', 'log'].map((ext) => [ext, 'text'] as const),
]);

const NOUN_BY_KIND: Record<FileKind, string> = {
  image: 'kép',
  video: 'videó',
  audio: 'hangfájl',
  subtitle: 'felirat',
  document: 'dokumentum',
  spreadsheet: 'táblázat',
  presentation: 'bemutató',
  archive: 'archívum',
  text: 'szövegfájl',
  other: 'fájl',
};

/**
 * A kiterjesztés formai szabálya megegyezik a `StorageService.buildKey`
 * whitelist-jével (8. fejezet): legfeljebb 10 kisbetűs alfanumerikus karakter.
 * Így egy "Szerződés. Végleges változat" jellegű név nem kap szóközös,
 * értelmetlen "kiterjesztést".
 */
const EXTENSION_PATTERN = /^[a-z0-9]{1,10}$/;

export function fileExtension(name: string): string | null {
  const trimmed = name.trim();
  const dotIndex = trimmed.lastIndexOf('.');
  // dotIndex <= 0: nincs pont, vagy rejtett fájl (".bashrc"), aminek nincs kiterjesztése.
  if (dotIndex <= 0) {
    return null;
  }
  const extension = trimmed.slice(dotIndex + 1).toLowerCase();
  return EXTENSION_PATTERN.test(extension) ? extension : null;
}

function kindFromMime(mimeType: string): FileKind | null {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'text/vtt' || mime === 'application/x-subrip') return 'subtitle';
  if (mime === 'application/pdf') return 'document';
  if (mime.startsWith('text/')) return 'text';
  return null;
}

export function describeFileType(name: string, mimeType: string): FileTypeInfo {
  const extension = fileExtension(name);
  const fromMime = kindFromMime(mimeType);
  const fromExtension = extension
    ? (KIND_BY_EXTENSION.get(extension) ?? null)
    : null;

  // A médiatípusú MIME megbízható; minden más esetben a kiterjesztés a pontosabb
  // (pl. egy `text/plain`-ként érkező `.srt` valójában felirat).
  const isMediaMime =
    fromMime === 'image' || fromMime === 'video' || fromMime === 'audio';
  const kind: FileKind = isMediaMime
    ? fromMime
    : (fromExtension ?? fromMime ?? 'other');

  const noun = NOUN_BY_KIND[kind];
  const typeLabel = extension
    ? `${extension.toUpperCase()}-${noun}`
    : noun.charAt(0).toUpperCase() + noun.slice(1);

  return { extension, kind, typeLabel };
}
