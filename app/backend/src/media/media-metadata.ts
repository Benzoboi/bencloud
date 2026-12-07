import exifReader from 'exif-reader';
import ffmpeg from 'fluent-ffmpeg';
import sharp from 'sharp';
import type { FileKind } from '../files/file-type';

/**
 * Médiafájlok technikai és fényképezési adatainak kiolvasása a fájlinformációs
 * panelhez (11.3 alfejezet).
 *
 * Képeknél a `sharp` a fájl fejlécéből adja a felbontást és a nyers EXIF-blokkot,
 * amelyet az `exif-reader` bont mezőkre; videóknál és hangfájloknál az `ffprobe`
 * (a `fluent-ffmpeg` csomagon keresztül, ahogy a `MediaService` is használja,
 * 8. fejezet) a konténer és a streamek adatait.
 */

export interface MediaTechnicalInfo {
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  frameRate: number | null;
  bitRate: number | null;
  audioTrackCount: number | null;
}

export interface PhotoInfo {
  /**
   * A felvétel ideje időzóna nélküli "falióra-időként", pl. "2024-07-15T14:32:10".
   * Az EXIF nem tárol időzónát, ezért szándékosan nincs `Z` utótag: UTC-ként
   * értelmezve egy budapesti böngészőben órákkal eltolva jelenne meg.
   */
  takenAt: string | null;
  cameraMake: string | null;
  cameraModel: string | null;
}

export interface MediaMetadata {
  media: MediaTechnicalInfo | null;
  photo: PhotoInfo | null;
}

interface ProbedStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
}

interface ProbedData {
  streams: ProbedStream[];
  format?: { duration?: number | string; bit_rate?: number | string };
}

type ParsedExif = ReturnType<typeof exifReader>;

/** Az ffprobe képkocka-sebessége tört alakú (pl. NTSC-nél "30000/1001"). */
export function parseFrameRate(value: string | undefined): number | null {
  if (!value) {
    return null;
  }
  const [numeratorText, denominatorText] = value.split('/');
  const numerator = Number(numeratorText);
  const denominator =
    denominatorText === undefined ? 1 : Number(denominatorText);
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    numerator === 0 ||
    denominator === 0
  ) {
    return null;
  }
  return Math.round((numerator / denominator) * 100) / 100;
}

/**
 * Az `exif-reader` az időzóna nélküli EXIF-időpontot UTC `Date`-ként adja vissza,
 * így az ISO-alak első 19 karaktere pontosan az eredeti falióra-idő.
 */
export function toNaiveDateTime(value: unknown): string | null {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    return null;
  }
  return value.toISOString().slice(0, 19);
}

/**
 * Az 5–8. EXIF-orientáció 90°-os elforgatást ír elő: a telefonnal állva
 * készített fotó fekvő pixeladatokkal és egy "forgasd el" jelöléssel tárolódik.
 * A megjelenített felbontáshoz ilyenkor a szélességet és a magasságot fel kell cserélni.
 */
export function displayDimensions(
  width: number | null,
  height: number | null,
  orientation: number | null,
): { width: number | null; height: number | null } {
  if (orientation !== null && orientation >= 5 && orientation <= 8) {
    return { width: height, height: width };
  }
  return { width, height };
}

function textOrNull(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  // Egyes fényképezőgépek a mezőt NUL karakterekkel töltik ki a rögzített hosszig.
  const cleaned = value.replace(/\0/g, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function numberOrNull(value: unknown): number | null {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseFloat(value)
        : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

const NO_AV_INFO = {
  durationSeconds: null,
  videoCodec: null,
  audioCodec: null,
  frameRate: null,
  bitRate: null,
  audioTrackCount: null,
};

async function probeImage(path: string): Promise<MediaMetadata> {
  const meta = await sharp(path).metadata();

  let exif: ParsedExif | null = null;
  if (meta.exif) {
    try {
      exif = exifReader(meta.exif);
    } catch {
      // Hibás EXIF-blokk: a felbontás ettől még megjeleníthető.
      exif = null;
    }
  }

  const { width, height } = displayDimensions(
    meta.width ?? null,
    meta.height ?? null,
    meta.orientation ?? null,
  );
  const photo: PhotoInfo = {
    takenAt: toNaiveDateTime(
      exif?.Photo?.DateTimeOriginal ?? exif?.Image?.DateTime,
    ),
    cameraMake: textOrNull(exif?.Image?.Make),
    cameraModel: textOrNull(exif?.Image?.Model),
  };
  const hasPhotoInfo =
    photo.takenAt !== null ||
    photo.cameraMake !== null ||
    photo.cameraModel !== null;

  return {
    media: { width, height, ...NO_AV_INFO },
    photo: hasPhotoInfo ? photo : null,
  };
}

function ffprobe(path: string): Promise<ProbedData> {
  return new Promise<ProbedData>((resolve, reject) => {
    ffmpeg.ffprobe(path, (err: Error | null, data: ProbedData) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(data);
    });
  });
}

async function probeAudioVideo(
  path: string,
  kind: 'video' | 'audio',
): Promise<MediaTechnicalInfo> {
  const data = await ffprobe(path);
  // Hangfájlnál a beágyazott albumborító is "video" streamként jelenik meg — az nem a fájl felbontása.
  const video =
    kind === 'video'
      ? data.streams.find(
          (stream) => stream.codec_type === 'video' && stream.width,
        )
      : undefined;
  const audioStreams = data.streams.filter(
    (stream) => stream.codec_type === 'audio',
  );

  return {
    width: video?.width ?? null,
    height: video?.height ?? null,
    durationSeconds: numberOrNull(data.format?.duration),
    videoCodec: video?.codec_name ?? null,
    audioCodec: audioStreams[0]?.codec_name ?? null,
    frameRate: video
      ? (parseFrameRate(video.avg_frame_rate) ??
        parseFrameRate(video.r_frame_rate))
      : null,
    bitRate: numberOrNull(data.format?.bit_rate),
    audioTrackCount: audioStreams.length,
  };
}

/**
 * Sosem dob kivételt: sérült, nem támogatott (pl. libheif nélküli HEIC) vagy
 * olvashatatlan fájl esetén üres eredményt ad, és a panel a technikai adatok
 * nélkül, a név/méret/dátum adatokkal jelenik meg.
 */
export async function probeMediaMetadata(
  absolutePath: string,
  kind: FileKind,
): Promise<MediaMetadata> {
  try {
    if (kind === 'image') {
      return await probeImage(absolutePath);
    }
    if (kind === 'video' || kind === 'audio') {
      return { media: await probeAudioVideo(absolutePath, kind), photo: null };
    }
  } catch {
    // Szándékosan elnyelve, lásd a függvény dokumentációját.
  }
  return { media: null, photo: null };
}
