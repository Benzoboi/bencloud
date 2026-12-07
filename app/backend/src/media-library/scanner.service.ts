import { Injectable, Logger } from '@nestjs/common';
import { Readable } from 'stream';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { MediaKind } from '../../generated/prisma/enums';
import { OmdbClient, type OmdbTitleData } from './omdb.client';
import {
  parseEpisodeName,
  parseMovieName,
  type ParsedEpisodeName,
} from './filename-parser';

export type ScanState = 'IDLE' | 'RUNNING' | 'DONE' | 'FAILED';

export interface ScanProgress {
  state: ScanState;
  /**
   * Az elvégzendő tételek száma: az új (még nem indexelt) videófájlok, valamint
   * a korábban besorolatlan, most újrapróbált címek együtt.
   */
  total: number;
  processed: number;
  /** Ahány tételhez sikerült külső metaadatot társítani. */
  matched: number;
  /** Ahány tétel besorolatlan maradt (nincs találat, vagy nem elemezhető a fájlnév). */
  unmatched: number;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}

interface LibraryRef {
  id: string;
  kind: MediaKind;
  folderId: string;
  ownerId: string;
}

interface ScannableFile {
  id: string;
  name: string;
}

/** Egy sikeresen elemzett epizód-fájl: a fájl és a fájlnévből kinyert adatai. */
interface ParsedEntry {
  parsed: ParsedEpisodeName;
  file: ScannableFile;
}

/** Egy korábban besorolatlan cím, amelyhez az ismételt szkennelés újra keres találatot. */
interface RetryableTitle {
  id: string;
  kind: MediaKind;
  parsedTitle: string;
  year: string | null;
}

const IDLE_PROGRESS: ScanProgress = {
  state: 'IDLE',
  total: 0,
  processed: 0,
  matched: 0,
  unmatched: 0,
  error: null,
  startedAt: null,
  finishedAt: null,
};

/**
 * A médiakönyvtár szkennelése (10.4 alfejezet).
 *
 * A szkennelés a feltöltési miniatűr-generáláshoz hasonlóan
 * "tűzoltás-és-felejtés" módon, a HTTP-kérés életciklusától függetlenül fut (4.
 * fejezet) — egy több száz fájlos könyvtár feldolgozása külső API-hívásokkal
 * együtt percekig tarthat, amit egyetlen kérés nem várhat meg. A haladást a
 * kliens külön végponton kérdezi le.
 *
 * A folyamat állapota szándékosan **memóriában** él: rövid életű, tranziens
 * adat, amelynek újraindítás utáni megőrzése nem indokolna külön táblát és
 * migrációt. A tartós információt (`lastScanAt`) a `MediaLibrary` rekord őrzi.
 */
@Injectable()
export class ScannerService {
  private readonly logger = new Logger(ScannerService.name);
  private readonly progressByLibrary = new Map<string, ScanProgress>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly omdb: OmdbClient,
  ) {}

  getProgress(libraryId: string): ScanProgress {
    return this.progressByLibrary.get(libraryId) ?? { ...IDLE_PROGRESS };
  }

  isRunning(libraryId: string): boolean {
    return this.getProgress(libraryId).state === 'RUNNING';
  }

  /** Elindítja a szkennelést a háttérben; azonnal visszatér. */
  start(library: LibraryRef): void {
    this.progressByLibrary.set(library.id, {
      ...IDLE_PROGRESS,
      state: 'RUNNING',
      startedAt: new Date(),
    });

    void this.run(library).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Szkennelés sikertelen (libraryId=${library.id}): ${message}`,
      );
      this.patch(library.id, {
        state: 'FAILED',
        error: message,
        finishedAt: new Date(),
      });
    });
  }

  private async run(library: LibraryRef): Promise<void> {
    await this.removeEmptySeries(library);

    const files = await this.collectUnindexedVideos(library);
    // A besorolatlan címek újrapróbálása csak beállított metaadat-szolgáltatás
    // mellett értelmes: kulcs nélkül minden kísérlet eleve `null` eredményt adna.
    const retryable = this.omdb.isConfigured()
      ? await this.prisma.mediaTitle.findMany({
          where: { libraryId: library.id, matchStatus: 'UNMATCHED' },
          select: { id: true, kind: true, parsedTitle: true, year: true },
        })
      : [];
    this.patch(library.id, { total: files.length + retryable.length });

    // Előbb az újrapróbálás: ha egy sorozat most kap IMDb-azonosítót, az ugyanebben
    // a szkennelésben felvett új epizódjai már ehhez kapcsolódva kapnak nevet.
    await this.retryUnmatched(library, retryable);

    if (library.kind === 'MOVIE') {
      await this.scanMovies(library, files);
    } else {
      await this.scanSeries(library, files);
    }

    await this.prisma.mediaLibrary.update({
      where: { id: library.id },
      data: { lastScanAt: new Date() },
    });
    this.patch(library.id, { state: 'DONE', finishedAt: new Date() });
  }

  /**
   * A könyvtár mappája alatti teljes részfa videófájljait gyűjti össze, kihagyva
   * azokat, amelyek már indexelve vannak. A rekurzív CTE ugyanaz a technika,
   * amit a `FoldersService.remove` is használ a részfa bejárására (8. fejezet) —
   * egyetlen lekérdezésben, alkalmazásoldali rekurzió nélkül.
   */
  private async collectUnindexedVideos(
    library: LibraryRef,
  ): Promise<ScannableFile[]> {
    return this.prisma.$queryRaw<ScannableFile[]>`
      WITH RECURSIVE subtree AS (
        SELECT id FROM "Folder" WHERE id = ${library.folderId} AND "deletedAt" IS NULL
        UNION ALL
        SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id WHERE f."deletedAt" IS NULL
      )
      SELECT f."id", f."name"
      FROM "File" f
      WHERE f."folderId" IN (SELECT id FROM subtree)
        AND f."deletedAt" IS NULL
        AND f."mimeType" LIKE 'video/%'
        AND NOT EXISTS (SELECT 1 FROM "MediaTitle" t WHERE t."fileId" = f."id")
        AND NOT EXISTS (SELECT 1 FROM "MediaEpisode" e WHERE e."fileId" = f."id")
      ORDER BY f."name" ASC
    `;
  }

  private async scanMovies(
    library: LibraryRef,
    files: ScannableFile[],
  ): Promise<void> {
    for (const file of files) {
      const parsed = parseMovieName(file.name);
      const found = await this.omdb.findByTitle(
        parsed.title,
        parsed.year,
        'movie',
      );

      await this.prisma.mediaTitle.create({
        data: {
          libraryId: library.id,
          kind: 'MOVIE',
          fileId: file.id,
          parsedTitle: parsed.title,
          matchStatus: found ? 'MATCHED' : 'UNMATCHED',
          ...(found
            ? await this.titleFieldsFrom(found)
            : { title: parsed.title, year: parsed.year, genres: [] }),
        },
      });

      this.countItem(library.id, found !== null);
    }
  }

  /**
   * Sorozatoknál a fájlokat előbb sorozatcím szerint csoportosítjuk, és
   * sorozatonként **egyetlen** cím-lekérdezést, évadonként **egyetlen**
   * epizódlista-lekérdezést indítunk (10.4 alfejezet, kvóta-optimalizáció).
   */
  private async scanSeries(
    library: LibraryRef,
    files: ScannableFile[],
  ): Promise<void> {
    const groups = new Map<string, ParsedEntry[]>();
    const unrecognized: ScannableFile[] = [];

    for (const file of files) {
      const parsed = parseEpisodeName(file.name);
      if (!parsed) {
        unrecognized.push(file);
        continue;
      }
      const key = parsed.seriesTitle.toLowerCase();
      const bucket = groups.get(key) ?? [];
      bucket.push({ parsed, file });
      groups.set(key, bucket);
    }

    if (unrecognized.length > 0) {
      this.countItem(library.id, false, unrecognized.length);
    }

    for (const entries of groups.values()) {
      await this.scanOneSeries(library, entries);
    }
  }

  private async scanOneSeries(
    library: LibraryRef,
    entries: ParsedEntry[],
  ): Promise<void> {
    const seriesTitle = entries[0].parsed.seriesTitle;

    const title = await this.findOrCreateSeriesTitle(library, seriesTitle);

    // Évadonként egyetlen epizódlista-lekérdezés, a listát azonosító szerint
    // indexelve, hogy az epizódok neve/értékelése kitölthető legyen.
    const seasons = new Set(entries.map((entry) => entry.parsed.season));
    const seasonData = new Map<
      number,
      Map<
        number,
        { name: string | null; airDate: string | null; rating: number | null }
      >
    >();
    if (title.imdbId) {
      for (const season of seasons) {
        const episodes = await this.omdb.getSeason(title.imdbId, season);
        seasonData.set(
          season,
          new Map(
            episodes.map((episode) => [
              episode.episode,
              {
                name: episode.title,
                airDate: episode.released,
                rating: episode.imdbRating,
              },
            ]),
          ),
        );
      }
    }

    for (const { parsed, file } of entries) {
      const info = seasonData.get(parsed.season)?.get(parsed.episode) ?? null;
      // Ugyanaz az évad/epizód kétszer is előfordulhat (pl. eltérő minőségű
      // duplikátum) — az egyedi megszorítás miatt ilyenkor a másodikat kihagyjuk.
      const conflict = await this.prisma.mediaEpisode.findUnique({
        where: {
          titleId_season_episode: {
            titleId: title.id,
            season: parsed.season,
            episode: parsed.episode,
          },
        },
        select: { id: true },
      });

      if (!conflict) {
        await this.prisma.mediaEpisode.create({
          data: {
            titleId: title.id,
            fileId: file.id,
            season: parsed.season,
            episode: parsed.episode,
            name: info?.name ?? null,
            airDate: info?.airDate ?? null,
            imdbRating: info?.rating ?? null,
          },
        });
      }

      this.countItem(library.id, info !== null);
    }
  }

  private async findOrCreateSeriesTitle(
    library: LibraryRef,
    seriesTitle: string,
  ): Promise<{ id: string; imdbId: string | null }> {
    const existing = await this.prisma.mediaTitle.findFirst({
      where: {
        libraryId: library.id,
        kind: 'SERIES',
        parsedTitle: { equals: seriesTitle, mode: 'insensitive' },
      },
      select: { id: true, imdbId: true },
    });
    if (existing) {
      return existing;
    }

    const found = await this.omdb.findByTitle(seriesTitle, null, 'series');
    const created = await this.prisma.mediaTitle.create({
      data: {
        libraryId: library.id,
        kind: 'SERIES',
        parsedTitle: seriesTitle,
        matchStatus: found ? 'MATCHED' : 'UNMATCHED',
        ...(found
          ? await this.titleFieldsFrom(found)
          : { title: seriesTitle, genres: [] }),
      },
      select: { id: true, imdbId: true },
    });
    return created;
  }

  /**
   * A korábban besorolatlan (`UNMATCHED`) címek újrapróbálása (10.4 alfejezet).
   *
   * E nélkül az FR-26 szerinti "előbb kulcs nélkül, később kulccsal" használat
   * zsákutca lenne: a szkennelés csak az új fájlokat dolgozza fel, így a kulcs
   * beállítása előtt indexelt címek sosem kapnának metaadatot. A kézzel javított
   * (`MANUAL`) címeket szándékosan nem érinti.
   */
  private async retryUnmatched(
    library: LibraryRef,
    titles: RetryableTitle[],
  ): Promise<void> {
    for (const title of titles) {
      const isMovie = title.kind === 'MOVIE';
      const found = await this.omdb.findByTitle(
        title.parsedTitle,
        // Besorolatlan filmnél a `year` mező a fájlnévből kinyert évszámot őrzi.
        isMovie ? title.year : null,
        isMovie ? 'movie' : 'series',
      );
      if (found) {
        await this.prisma.mediaTitle.update({
          where: { id: title.id },
          data: {
            ...(await this.titleFieldsFrom(found)),
            matchStatus: 'MATCHED',
          },
        });
        if (!isMovie) {
          await this.enrichSeriesEpisodes(title.id, found.imdbId);
        }
      }
      this.countItem(library.id, found !== null);
    }
  }

  /**
   * Egy sorozat összes meglévő epizódjának nevét és értékelését a megadott
   * IMDb-azonosító szerint (újra)tölti, évadonként egyetlen kéréssel. A korábban
   * betöltött epizód-leírást törli: új párosításnál az egy másik sorozathoz
   * tartozhatott, megnyitáskor pedig úgyis újratöltődik (10.6 alfejezet).
   */
  async enrichSeriesEpisodes(titleId: string, imdbId: string): Promise<void> {
    const episodes = await this.prisma.mediaEpisode.findMany({
      where: { titleId },
      select: { id: true, season: true, episode: true },
    });
    const seasons = new Set(episodes.map((episode) => episode.season));
    for (const season of seasons) {
      const seasonEpisodes = await this.omdb.getSeason(imdbId, season);
      const byNumber = new Map(
        seasonEpisodes.map((entry) => [entry.episode, entry]),
      );
      for (const episode of episodes.filter((e) => e.season === season)) {
        const info = byNumber.get(episode.episode);
        await this.prisma.mediaEpisode.update({
          where: { id: episode.id },
          data: {
            name: info?.title ?? null,
            airDate: info?.released ?? null,
            imdbRating: info?.imdbRating ?? null,
            plot: null,
          },
        });
      }
    }
  }

  /**
   * Azokat a sorozat-címeket törli, amelyeknek minden epizód-fájlját időközben
   * törölték. A `MediaEpisode` a fájllal együtt kaszkádolva törlődik, a sorozat
   * szintű `MediaTitle` viszont nem — e nélkül üres csempék maradnának a
   * rácsban, a helyben tárolt borítójuk pedig árván a lemezen.
   */
  private async removeEmptySeries(library: LibraryRef): Promise<void> {
    const empty = await this.prisma.mediaTitle.findMany({
      where: { libraryId: library.id, kind: 'SERIES', episodes: { none: {} } },
      select: { id: true, posterKey: true },
    });
    if (empty.length === 0) {
      return;
    }
    await this.prisma.mediaTitle.deleteMany({
      where: { id: { in: empty.map((title) => title.id) } },
    });
    for (const title of empty) {
      if (title.posterKey) {
        await this.storage.delete(title.posterKey);
      }
    }
  }

  private countItem(libraryId: string, matched: boolean, count = 1): void {
    const current = this.getProgress(libraryId);
    this.patch(libraryId, {
      processed: current.processed + count,
      ...(matched
        ? { matched: current.matched + count }
        : { unmatched: current.unmatched + count }),
    });
  }

  /** Az OMDb-adatokból összeállítja a `MediaTitle` mezőit, a borítót helyben eltárolva. */
  async titleFieldsFrom(data: OmdbTitleData): Promise<{
    imdbId: string;
    title: string;
    year: string | null;
    plot: string | null;
    genres: string[];
    director: string | null;
    actors: string | null;
    runtime: string | null;
    imdbRating: number | null;
    posterKey: string | null;
  }> {
    return {
      imdbId: data.imdbId,
      title: data.title,
      year: data.year,
      plot: data.plot,
      genres: data.genres,
      director: data.director,
      actors: data.actors,
      runtime: data.runtime,
      imdbRating: data.imdbRating,
      posterKey: await this.cachePoster(data.posterUrl),
    };
  }

  /**
   * A borítót egyszer letölti és a tárolóba írja (NFR-2, 10.3 alfejezet).
   * Sikertelenség esetén `null` — hiányzó borító miatt egy egyébként helyes
   * találat nem veszhet el.
   */
  async cachePoster(posterUrl: string | null): Promise<string | null> {
    if (!posterUrl) {
      return null;
    }
    const buffer = await this.omdb.downloadPoster(posterUrl);
    if (!buffer) {
      return null;
    }
    const key = this.storage.buildKey('poster.jpg', 'posters');
    await this.storage.write(key, Readable.from(buffer));
    return key;
  }

  private patch(libraryId: string, changes: Partial<ScanProgress>): void {
    const current = this.getProgress(libraryId);
    this.progressByLibrary.set(libraryId, { ...current, ...changes });
  }
}
