import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import ffmpeg from 'fluent-ffmpeg';
import { rm } from 'fs/promises';
import { join } from 'path';
import sharp from 'sharp';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { probeMediaMetadata } from './media-metadata';

const THUMBNAIL_MAX_DIMENSION = 320;

export interface ThumbnailableFile {
  id: string;
  mimeType: string;
  storageKey: string;
}

export interface AudioTrackInfo {
  /** 0-alapú index az adott fájl hangsávjai KÖZÖTT (nem a globális stream-index) — ez felel meg az ffmpeg `-map 0:a:<n>` szintaxisának. */
  audioIndex: number;
  language: string | null;
  codec: string;
}

export interface SubtitleTrackInfo {
  fileId: string;
  label: string;
  language: string | null;
}

export interface StreamableVideoFile {
  id: string;
  mimeType: string;
  storageKey: string;
}

export interface SubtitleSiblingLookup {
  id: string;
  name: string;
  folderId: string;
  ownerId: string;
}

/**
 * A `@types/fluent-ffmpeg` csomag `ffprobe()` callback-jének `data` paramétere
 * a csomag típusdefiníciója szerint `FfprobeData`-nak lenne deklarálva, de az
 * `export =` névtér-exportálás miatt `ffmpeg.FfprobeData`-ként hivatkozva a
 * TypeScript ESLint `no-unsafe-*` szabályai `any`-ként érzékelték a mezőket —
 * ezért csak a ténylegesen használt mezőket lefedő, saját, szűkített típust
 * deklaráljuk, ami egyértelműen (nem `any`) típusú marad.
 */
interface ProbedMediaStream {
  codec_type?: string;
  codec_name?: string;
  tags?: Record<string, string | number>;
}

interface ProbedMediaData {
  streams: ProbedMediaStream[];
}

/**
 * A hangsáv-remux gyorsítótár determinisztikus kulcsa — a `FilesService`/`FoldersService`
 * törlési logikájának is szüksége van rá, hogy a fájl törlésekor a gyorsítótárazott
 * variánsokat is eltávolítsa (különben árván maradnának a lemezen).
 */
export function audioVariantKey(fileId: string, audioIndex: number): string {
  return `variants/${fileId}-a${audioIndex}.mp4`;
}

/**
 * A böngészőkompatibilis lejátszási variáns gyorsítótár-kulcsa (13. fejezet,
 * "univerzális lejátszás") — ugyanaz a törlési-kötelezettség vonatkozik rá,
 * mint az `audioVariantKey`-re.
 */
export function playableVideoKey(fileId: string): string {
  return `variants/${fileId}-playable.mp4`;
}

export type PlaybackStatus = 'ready' | 'processing' | 'unsupported';

/** A `<video>` elem natívan, feldolgozás nélkül lejátssza — a feltöltések túlnyomó többsége. */
const NATIVELY_PLAYABLE_MIME_TYPES = new Set(['video/mp4', 'video/webm']);
const COMPATIBLE_VIDEO_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1']);
const COMPATIBLE_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'vorbis']);

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  /**
   * Folyamatban lévő, illetve véglegesen sikertelen lejátszási előkészítések
   * fájl-azonosítói (13. fejezet). Egyetlen szerverpéldányra
   * méretezett, memóriabeli állapot (NFR-1: egygépes otthoni telepítés) — újraindítás
   * után egy félbeszakadt előkészítés egyszerűen újraindul a következő kéréskor,
   * egy korábban sikertelen pedig újra megpróbálódik, ami elfogadható, mert a
   * `preparePlayableVariant` maga idempotens (a kimenetet csak sikeres lefutás
   * után fogadja örökbe a végleges kulcs alá).
   */
  private readonly playbackJobs = new Set<string>();
  private readonly playbackFailures = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Tűzoltás-és-felejtés (fire-and-forget) miniatűr-generálás: a feltöltési
   * kérés válasza nem várja meg ezt (4. fejezet, 4.4.1 — "aszinkron módon").
   * Sikertelen generálás (pl. ismeretlen kodek, sérült fájl) esetén a
   * `thumbnailKey` egyszerűen `null` marad — a miniatűr (FR-11/FR-12) csak
   * kiegészíti a feltöltést, ezért nem hiúsíthatja meg azt (FR-8, Must).
   */
  generateThumbnailAsync(file: ThumbnailableFile): void {
    this.generateThumbnail(file).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Miniatűr-generálás sikertelen (fileId=${file.id}): ${message}`,
      );
    });
  }

  private async generateThumbnail(file: ThumbnailableFile): Promise<void> {
    const isImage = file.mimeType.startsWith('image/');
    const isVideo = file.mimeType.startsWith('video/');
    if (!isImage && !isVideo) {
      return;
    }

    const thumbnailKey = this.storage.buildKey(`${file.id}.webp`, 'thumbnails');
    const thumbnailPath = this.storage.toAbsolutePath(thumbnailKey);
    const sourcePath = this.storage.toAbsolutePath(file.storageKey);

    if (isImage) {
      await sharp(sourcePath)
        .resize(THUMBNAIL_MAX_DIMENSION, THUMBNAIL_MAX_DIMENSION, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 80 })
        .toFile(thumbnailPath);
    } else {
      const framePath = await this.extractVideoFrame(sourcePath);
      try {
        await sharp(framePath)
          .resize(THUMBNAIL_MAX_DIMENSION, THUMBNAIL_MAX_DIMENSION, {
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 80 })
          .toFile(thumbnailPath);
      } finally {
        await rm(framePath, { force: true });
      }
    }

    // Nyers UPDATE a Prisma-kliens helyett: a `@updatedAt` mező így nem változik,
    // vagyis a "Módosítva" időpont a felhasználói módosításokat (átnevezés,
    // áthelyezés) jelzi, nem a háttérben lefutó feldolgozást (11.3 alfejezet).
    await this.prisma
      .$executeRaw`UPDATE "File" SET "thumbnailKey" = ${thumbnailKey} WHERE "id" = ${file.id}`;
  }

  /**
   * Egyetlen előnézeti képkockát nyer ki a videóból `ffmpeg`-gel (a `fluent-ffmpeg`
   * csomagon keresztül), a videó hosszának 10%-ánál — ez a fix időbélyeggel (pl.
   * mindig 1. másodperc) szemben rövid videóknál sem hibázik, és jellemzően elkerüli
   * az esetleges fekete/átmeneti kezdőképkockákat.
   */
  private extractVideoFrame(sourcePath: string): Promise<string> {
    const frameName = `${randomUUID()}.png`;
    return new Promise<string>((resolve, reject) => {
      ffmpeg(sourcePath)
        .on('end', () => resolve(join(this.storage.tempDir, frameName)))
        .on('error', (err: Error) => reject(err))
        .screenshots({
          timestamps: ['10%'],
          filename: frameName,
          folder: this.storage.tempDir,
        });
    });
  }

  /**
   * Tűzoltás-és-felejtés hangsáv-detektálás videó feltöltésekor: `ffprobe`-bal
   * (a `fluent-ffmpeg` csomagon keresztül) lekérdezi a fájlban található
   * hangsávokat, és az eredményt a `File.audioTracks` JSON mezőben tárolja el —
   * ez teszi lehetővé, hogy a kliens (9. fejezet, VideoPlayer) tudja, van-e
   * egynél több hangsáv, és ha igen, milyen nyelvűek.
   */
  detectAudioTracksAsync(file: { id: string; storageKey: string }): void {
    this.detectAudioTracks(this.storage.toAbsolutePath(file.storageKey))
      .then(
        (tracks) =>
          // Lásd generateThumbnail: nyers UPDATE, hogy a háttérfolyamat ne módosítsa az `updatedAt`-et.
          this.prisma
            .$executeRaw`UPDATE "File" SET "audioTracks" = ${JSON.stringify(tracks)}::jsonb WHERE "id" = ${file.id}`,
      )
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Hangsáv-detektálás sikertelen (fileId=${file.id}): ${message}`,
        );
      });
  }

  private detectAudioTracks(sourcePath: string): Promise<AudioTrackInfo[]> {
    return new Promise<AudioTrackInfo[]>((resolve, reject) => {
      ffmpeg.ffprobe(sourcePath, (err: Error | null, data: ProbedMediaData) => {
        if (err) {
          reject(err);
          return;
        }
        const audioStreams = data.streams.filter(
          (stream) => stream.codec_type === 'audio',
        );
        resolve(
          audioStreams.map((stream, index) => {
            const language = stream.tags?.language;
            return {
              audioIndex: index,
              language: typeof language === 'string' ? language : null,
              codec: stream.codec_name ?? 'ismeretlen',
            };
          }),
        );
      });
    });
  }

  /**
   * Tűzoltás-és-felejtés EXIF felvételi idő -detektálás kép feltöltésekor
   * (14. fejezet, Galéria dátumtartomány-szűrő): a `probeMediaMetadata` már a
   * fájlinformációs panelhez (11.3 alfejezet) is kiolvassa az EXIF
   * `DateTimeOriginal` mezőt — itt csak eltároljuk a `File.takenAt`
   * oszlopban, hogy a Galéria szűrője ne kelljen minden kereséskor
   * újraolvassa a fájlokat lemezről. Ha nincs EXIF-adat, a mező `null` marad,
   * és a szűrés a feltöltési időre (`createdAt`) esik vissza.
   */
  detectTakenAtAsync(file: { id: string; storageKey: string }): void {
    this.detectTakenAt(file).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `EXIF felvételi idő detektálása sikertelen (fileId=${file.id}): ${message}`,
      );
    });
  }

  private async detectTakenAt(file: {
    id: string;
    storageKey: string;
  }): Promise<void> {
    const metadata = await probeMediaMetadata(
      this.storage.toAbsolutePath(file.storageKey),
      'image',
    );
    const takenAt = metadata.photo?.takenAt;
    if (!takenAt) return;
    // Lásd generateThumbnail: nyers UPDATE, hogy a háttérfolyamat ne módosítsa az `updatedAt`-et.
    await this.prisma
      .$executeRaw`UPDATE "File" SET "takenAt" = ${`${takenAt}Z`}::timestamptz WHERE "id" = ${file.id}`;
  }

  /**
   * Univerzális lejátszás (13. fejezet): eldönti, hogy a fájl a
   * böngészőben azonnal lejátszható-e, és ha nem, elindítja (ha még nem fut) a
   * háttérbeli előkészítést — tűz-és-felejt módon, ugyanúgy, ahogy a
   * miniatűr-generálás. A hívó (a `/media/:fileId/tracks` végpont, `MediaController`)
   * ezt minden lekérdezéskor meghívja; a kliens `processing` válasz esetén
   * ismételt lekérdezéssel (polling) vár a kész variánsra.
   *
   * A státusz eldöntése kizárólag a lemezen lévő állapotból (variáns létezik-e)
   * és a memóriabeli `playbackJobs`/`playbackFailures` halmazokból történik —
   * nincs hozzá dedikált adatbázis-oszlop, ugyanaz a döntés, mint a hangsáv-variánsoknál.
   */
  async getPlaybackStatus(file: StreamableVideoFile): Promise<PlaybackStatus> {
    if (
      !file.mimeType.startsWith('video/') ||
      NATIVELY_PLAYABLE_MIME_TYPES.has(file.mimeType)
    ) {
      return 'ready';
    }
    if (await this.storage.exists(playableVideoKey(file.id))) {
      return 'ready';
    }
    if (this.playbackFailures.has(file.id)) {
      return 'unsupported';
    }
    if (!this.playbackJobs.has(file.id)) {
      this.playbackJobs.add(file.id);
      this.preparePlayableVariant(file)
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.warn(
            `Lejátszási előkészítés sikertelen (fileId=${file.id}): ${message}`,
          );
          this.playbackFailures.add(file.id);
        })
        .finally(() => this.playbackJobs.delete(file.id));
    }
    return 'processing';
  }

  /**
   * A kodekektől függően vagy csak átcsomagolja a fájlt MP4 tárolóba (gyors,
   * `-c copy`, ha a kép/hang kodek már böngészőkompatibilis — pl. egy telefon
   * által exportált, H.264/AAC tartalmú `.mov`), vagy teljesen újrakódolja
   * H.264/AAC-re (lassabb, CPU-igényes — csak akkor, ha a forrás kodek
   * valóban lejátszhatatlan a böngészőben, pl. egy régi DivX/WMV fájl).
   */
  private async preparePlayableVariant(
    file: StreamableVideoFile,
  ): Promise<void> {
    const sourcePath = this.storage.toAbsolutePath(file.storageKey);
    const { videoCodec, audioCodec } = await this.probeCodecs(sourcePath);
    if (!videoCodec) {
      throw new Error('Nem található videósáv a fájlban.');
    }
    const compatible =
      COMPATIBLE_VIDEO_CODECS.has(videoCodec) &&
      (audioCodec === null || COMPATIBLE_AUDIO_CODECS.has(audioCodec));

    const tempPath = join(this.storage.tempDir, `${randomUUID()}.mp4`);
    await this.runFfmpeg(
      sourcePath,
      tempPath,
      compatible
        ? ['-c', 'copy']
        : [
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '23',
            '-c:a',
            'aac',
            '-movflags',
            '+faststart',
          ],
    );
    await this.storage.adopt(tempPath, playableVideoKey(file.id));
  }

  private probeCodecs(
    sourcePath: string,
  ): Promise<{ videoCodec: string | null; audioCodec: string | null }> {
    return new Promise((resolve, reject) => {
      ffmpeg.ffprobe(sourcePath, (err: Error | null, data: ProbedMediaData) => {
        if (err) {
          reject(err);
          return;
        }
        const video = data.streams.find(
          (stream) => stream.codec_type === 'video',
        );
        const audio = data.streams.find(
          (stream) => stream.codec_type === 'audio',
        );
        resolve({
          videoCodec: video?.codec_name ?? null,
          audioCodec: audio?.codec_name ?? null,
        });
      });
    });
  }

  private runFfmpeg(
    sourcePath: string,
    destPath: string,
    outputOptions: string[],
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      ffmpeg(sourcePath)
        .outputOptions(outputOptions)
        .on('end', () => resolve())
        .on('error', (err: Error) => reject(err))
        .save(destPath);
    });
  }

  /**
   * Az adott videó tényleges streamelendő tárolási kulcsát adja vissza. Az alap
   * forrás az eredeti fájl, kivéve, ha az univerzális lejátszás (fent) egy
   * böngészőkompatibilis variánst már elkészített — ez utóbbi esetben az a
   * variáns az alap, hogy egy esetleges hangsáv-remux (lásd alább) is erre,
   * ne az eredeti, esetleg lejátszhatatlan kodekű fájlra épüljön.
   *
   * `audioIndex` hiánya vagy 0 esetén ez az alap forrás egyenesen a válasz;
   * egyéb esetben egy, az adott hangsávra remux-olt (újrakódolás NÉLKÜLI,
   * `-c copy` stream-másolással előállított), lemezen gyorsítótárazott
   * variáns — csak első kéréskor generálva, utána a gyorsítótárból szolgálva
   * ki. A `-c copy` miatt ez lényegesen gyorsabb és kisebb erőforrás-igényű,
   * mint egy teljes újrakódolás, és a HTTP range-request alapú tekerés
   * (NFR-5) is változatlanul működik rajta, mivel valódi, teljes fájlként
   * kerül a lemezre — nem élő, pipe-olt ffmpeg-folyamatként.
   */
  async resolveStreamSource(
    file: StreamableVideoFile,
    audioIndex: number | undefined,
  ): Promise<string> {
    if (!file.mimeType.startsWith('video/')) {
      return file.storageKey;
    }
    const baseKey = (await this.storage.exists(playableVideoKey(file.id)))
      ? playableVideoKey(file.id)
      : file.storageKey;

    if (audioIndex === undefined || audioIndex === 0) {
      return baseKey;
    }
    const variantKey = audioVariantKey(file.id, audioIndex);
    if (await this.storage.exists(variantKey)) {
      return variantKey;
    }
    const tempPath = join(this.storage.tempDir, `${randomUUID()}.mp4`);
    await this.runFfmpeg(this.storage.toAbsolutePath(baseKey), tempPath, [
      '-map 0:v:0',
      `-map 0:a:${audioIndex}`,
      '-c copy',
    ]);
    await this.storage.adopt(tempPath, variantKey);
    return variantKey;
  }

  /**
   * A videóval azonos mappában, azonos alapnévvel (kiterjesztés nélkül) kezdődő
   * `.srt`/`.vtt` fájlokat tekinti a videóhoz tartozó feliratnak — ugyanaz a
   * fájlnév-konvenció alapú párosítás, amit más házi médiaszerverek (pl. Plex,
   * Jellyfin) is alkalmaznak, dedikált adatbázis-kapcsolat nélkül. A nyelvi
   * címke (ha van) a fájlnév második kiterjesztéséből származik, pl.
   * "film.en.srt" -> "en".
   */
  async findSubtitleTracks(
    video: SubtitleSiblingLookup,
  ): Promise<SubtitleTrackInfo[]> {
    const baseName = this.stripExtension(video.name).toLowerCase();
    const candidates = await this.prisma.file.findMany({
      where: {
        folderId: video.folderId,
        ownerId: video.ownerId,
        id: { not: video.id },
        OR: [
          { name: { endsWith: '.srt', mode: 'insensitive' } },
          { name: { endsWith: '.vtt', mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true },
    });
    return candidates
      .filter((candidate) =>
        this.stripExtension(candidate.name).toLowerCase().startsWith(baseName),
      )
      .map((candidate) => {
        const language = this.extractLanguageTag(candidate.name);
        return {
          fileId: candidate.id,
          label: language ? language.toUpperCase() : 'Felirat',
          language,
        };
      });
  }

  private stripExtension(name: string): string {
    const dotIndex = name.lastIndexOf('.');
    return dotIndex === -1 ? name : name.slice(0, dotIndex);
  }

  private extractLanguageTag(name: string): string | null {
    const withoutExtension = this.stripExtension(name);
    const parts = withoutExtension.split('.');
    return parts.length > 1 ? parts[parts.length - 1] : null;
  }
}
