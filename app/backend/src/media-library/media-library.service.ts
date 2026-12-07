import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { PermissionsService } from '../permissions/permissions.service';
import { MediaKind } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { OmdbClient, type OmdbSearchHit } from './omdb.client';
import { ScannerService, type ScanProgress } from './scanner.service';
import { CreateLibraryDto } from './dto/create-library.dto';
import { UpdateLibraryDto } from './dto/update-library.dto';
import { ListTitlesQueryDto } from './dto/list-titles-query.dto';

/**
 * A lomtárba helyezett fájlok (12.5 alfejezet) a médiakönyvtárban sem látszanak:
 * egy epizód akkor él, ha a fájlja aktív; egy film akkor, ha a fájlja aktív; egy
 * sorozat akkor, ha legalább egy epizódja él. Mivel a cím-rekordok megmaradnak,
 * a fájl visszaállításakor a cím változatlanul visszatér a könyvtárba.
 */
const ACTIVE_EPISODE = { file: { deletedAt: null } };
const VISIBLE_TITLE = {
  OR: [
    { kind: 'MOVIE' as const, file: { deletedAt: null } },
    { episodes: { some: ACTIVE_EPISODE } },
  ],
};

export interface LibraryDto {
  id: string;
  name: string;
  kind: MediaKind;
  folderId: string;
  folderName: string | null;
  lastScanAt: Date | null;
  titleCount: number;
}

export interface TitleSummaryDto {
  id: string;
  kind: MediaKind;
  title: string;
  year: string | null;
  imdbRating: number | null;
  matchStatus: string;
  hasPoster: boolean;
  /** MOVIE esetén a lejátszandó fájl azonosítója; SERIES esetén `null`. */
  fileId: string | null;
  /** Az a fájl, amelynek generált képkockája háttérképként használható (10.7 alfejezet). */
  backdropFileId: string | null;
  episodeCount: number;
}

export interface EpisodeDto {
  id: string;
  season: number;
  episode: number;
  name: string | null;
  plot: string | null;
  airDate: string | null;
  imdbRating: number | null;
  fileId: string;
}

export interface TitleDetailDto extends TitleSummaryDto {
  imdbId: string | null;
  parsedTitle: string;
  plot: string | null;
  genres: string[];
  director: string | null;
  actors: string | null;
  runtime: string | null;
  episodes: EpisodeDto[];
}

@Injectable()
export class MediaLibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly omdb: OmdbClient,
    private readonly scanner: ScannerService,
    private readonly permissions: PermissionsService,
  ) {}

  /** A kliens ez alapján dönti el, felajánlja-e egyáltalán a metaadat-funkciókat. */
  isMetadataAvailable(): boolean {
    return this.omdb.isConfigured();
  }

  async create(
    user: AuthenticatedUser,
    dto: CreateLibraryDto,
  ): Promise<LibraryDto> {
    const folder = await this.prisma.folder.findUnique({
      where: { id: dto.folderId },
      select: { id: true, ownerId: true },
    });
    if (!folder) {
      throw new NotFoundException('A megadott mappa nem található.');
    }
    // A könyvtár csak *indexel*, nem módosítja a mappát (10.1 alfejezet), ezért
    // — a mappa-áthelyezéssel ellentétben (8. fejezet) — nem korlátozzuk a
    // tulajdonosra: egy vele megosztott (közvetlen vagy örökölt, 12.1 alfejezet)
    // mappát is kijelölhet könyvtárnak, aki legalább megtekintheti azt. A
    // létrejövő `MediaLibrary` ekkor is a *kijelölő* felhasználóé — ez a saját,
    // személyes nézete a megosztott tartalomról (10.10 alfejezet).
    const hasAccess = await this.permissions.hasFolderAccess(
      user.userId,
      dto.folderId,
      'VIEW',
    );
    if (!hasAccess) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a mappához.');
    }

    const existing = await this.prisma.mediaLibrary.findUnique({
      where: {
        ownerId_folderId: { ownerId: user.userId, folderId: dto.folderId },
      },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        'Ez a mappa már ki van jelölve könyvtárként.',
      );
    }

    const library = await this.prisma.mediaLibrary.create({
      data: {
        name: dto.name.trim(),
        kind: dto.kind,
        folderId: dto.folderId,
        ownerId: user.userId,
      },
      include: {
        folder: { select: { name: true } },
        _count: { select: { titles: { where: VISIBLE_TITLE } } },
      },
    });
    return toLibraryDto(library);
  }

  async listMine(user: AuthenticatedUser): Promise<LibraryDto[]> {
    const libraries = await this.prisma.mediaLibrary.findMany({
      where: { ownerId: user.userId },
      orderBy: { createdAt: 'asc' },
      include: {
        folder: { select: { name: true } },
        _count: { select: { titles: { where: VISIBLE_TITLE } } },
      },
    });
    return libraries.map(toLibraryDto);
  }

  async update(
    user: AuthenticatedUser,
    libraryId: string,
    dto: UpdateLibraryDto,
  ): Promise<LibraryDto> {
    await this.assertOwnedLibrary(user, libraryId);
    const library = await this.prisma.mediaLibrary.update({
      where: { id: libraryId },
      data: { ...(dto.name !== undefined ? { name: dto.name.trim() } : {}) },
      include: {
        folder: { select: { name: true } },
        _count: { select: { titles: { where: VISIBLE_TITLE } } },
      },
    });
    return toLibraryDto(library);
  }

  /**
   * A könyvtár törlése kizárólag az *indexet* szünteti meg — a mappa és a benne
   * lévő fájlok érintetlenek maradnak. Ez a médiakönyvtár alapelve: nem tárol,
   * csak indexel (10.1 alfejezet).
   */
  async remove(user: AuthenticatedUser, libraryId: string): Promise<void> {
    await this.assertOwnedLibrary(user, libraryId);
    // Futó szkennelés közben a törlés idegen kulcs-hibára futtatná a szkennelőt.
    if (this.scanner.isRunning(libraryId)) {
      throw new ConflictException(
        'Szkennelés közben a könyvtár nem törölhető.',
      );
    }
    // A címek kaszkádolva törlődnek, a helyben tárolt borítóik viszont nem.
    const posters = await this.prisma.mediaTitle.findMany({
      where: { libraryId, posterKey: { not: null } },
      select: { posterKey: true },
    });
    await this.prisma.mediaLibrary.delete({ where: { id: libraryId } });
    for (const { posterKey } of posters) {
      if (posterKey) {
        await this.storage.delete(posterKey);
      }
    }
  }

  async startScan(
    user: AuthenticatedUser,
    libraryId: string,
  ): Promise<ScanProgress> {
    const library = await this.assertOwnedLibrary(user, libraryId);
    if (this.scanner.isRunning(libraryId)) {
      throw new ConflictException('A szkennelés már folyamatban van.');
    }
    this.scanner.start(library);
    return this.scanner.getProgress(libraryId);
  }

  async getScanStatus(
    user: AuthenticatedUser,
    libraryId: string,
  ): Promise<ScanProgress> {
    await this.assertOwnedLibrary(user, libraryId);
    return this.scanner.getProgress(libraryId);
  }

  async listTitles(
    user: AuthenticatedUser,
    libraryId: string,
    query: ListTitlesQueryDto,
  ): Promise<{
    titles: TitleSummaryDto[];
    page: number;
    pageSize: number;
    total: number;
  }> {
    await this.assertOwnedLibrary(user, libraryId);
    // Csak a látható címek (VISIBLE_TITLE): az összes epizódját elvesztett sorozat
    // (minden fájlját véglegesen törölték) rekordját és borítóját a következő
    // szkennelés takarítja el; a lomtárban lévő fájlok címei visszaállításig rejtve maradnak.
    // A `q`/`genre` a kontextuális keresés (14. fejezet) szűrői: cím-töredék és
    // pontos műfaj-egyezés a szkennelt OMDb-metaadatból, külön keresőoldal nélkül.
    const where = {
      libraryId,
      ...VISIBLE_TITLE,
      ...(query.q
        ? { title: { contains: query.q, mode: 'insensitive' as const } }
        : {}),
      ...(query.genre ? { genres: { has: query.genre } } : {}),
    };
    const skip = (query.page - 1) * query.pageSize;
    const [titles, total] = await Promise.all([
      this.prisma.mediaTitle.findMany({
        where,
        orderBy: { title: 'asc' },
        skip,
        take: query.pageSize,
        include: {
          file: { select: { id: true, thumbnailKey: true } },
          episodes: {
            where: ACTIVE_EPISODE,
            orderBy: [{ season: 'asc' }, { episode: 'asc' }],
            take: 1,
            select: { file: { select: { id: true, thumbnailKey: true } } },
          },
          _count: { select: { episodes: { where: ACTIVE_EPISODE } } },
        },
      }),
      this.prisma.mediaTitle.count({ where }),
    ]);
    return {
      titles: titles.map(toTitleSummary),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /**
   * A Filmek/Sorozatok oldal műfaj-szűrőjének (14. fejezet) lehetőséglistája:
   * a könyvtárban ténylegesen előforduló műfajok, ábécésorrendben. Dokumentált
   * egyszerűsítés: JS-ben lapítjuk a `genres` tömböket (nem SQL `unnest`-tel) —
   * egy személyes médiakönyvtár mérete mellett ez elhanyagolható költség.
   */
  async listGenres(
    user: AuthenticatedUser,
    libraryId: string,
  ): Promise<string[]> {
    await this.assertOwnedLibrary(user, libraryId);
    const titles = await this.prisma.mediaTitle.findMany({
      where: { libraryId, ...VISIBLE_TITLE },
      select: { genres: true },
    });
    const genres = new Set<string>();
    for (const title of titles) {
      for (const genre of title.genres) {
        genres.add(genre);
      }
    }
    return [...genres].sort((a, b) => a.localeCompare(b, 'hu'));
  }

  async getTitle(
    user: AuthenticatedUser,
    titleId: string,
  ): Promise<TitleDetailDto> {
    const title = await this.prisma.mediaTitle.findUnique({
      where: { id: titleId },
      include: {
        library: { select: { ownerId: true } },
        file: { select: { id: true, thumbnailKey: true, deletedAt: true } },
        episodes: {
          where: ACTIVE_EPISODE,
          orderBy: [{ season: 'asc' }, { episode: 'asc' }],
          include: { file: { select: { id: true, thumbnailKey: true } } },
        },
        _count: { select: { episodes: { where: ACTIVE_EPISODE } } },
      },
    });
    if (!title) {
      throw new NotFoundException('A cím nem található.');
    }
    if (title.library.ownerId !== user.userId) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a könyvtárhoz.');
    }
    // A listából rejtett (lomtárban lévő) cím adatlapja sem érhető el (VISIBLE_TITLE).
    const visible =
      title.kind === 'MOVIE'
        ? title.file?.deletedAt === null
        : title.episodes.length > 0;
    if (!visible) {
      throw new NotFoundException('A cím nem található.');
    }

    return {
      ...toTitleSummary(title),
      imdbId: title.imdbId,
      parsedTitle: title.parsedTitle,
      plot: title.plot,
      genres: title.genres,
      director: title.director,
      actors: title.actors,
      runtime: title.runtime,
      episodes: title.episodes.map((episode) => ({
        id: episode.id,
        season: episode.season,
        episode: episode.episode,
        name: episode.name,
        plot: episode.plot,
        airDate: episode.airDate,
        imdbRating: episode.imdbRating,
        fileId: episode.fileId,
      })),
    };
  }

  /** A borító tárolási kulcsa — a kontroller ez alapján streameli ki a fájlt. */
  async getPosterKey(
    user: AuthenticatedUser,
    titleId: string,
  ): Promise<string> {
    const title = await this.prisma.mediaTitle.findUnique({
      where: { id: titleId },
      select: { posterKey: true, library: { select: { ownerId: true } } },
    });
    if (!title) {
      throw new NotFoundException('A cím nem található.');
    }
    if (title.library.ownerId !== user.userId) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a könyvtárhoz.');
    }
    if (!title.posterKey) {
      throw new NotFoundException('Ehhez a címhez nem érhető el borító.');
    }
    return title.posterKey;
  }

  async searchMetadata(
    query: string,
    kind: 'movie' | 'series',
  ): Promise<OmdbSearchHit[]> {
    this.assertMetadataConfigured();
    return this.omdb.search(query, kind);
  }

  /**
   * Kézi újrapárosítás (10.6 alfejezet): a felhasználó által választott IMDb-
   * azonosítóval újratölti a metaadatokat, és a státuszt `MANUAL`-ra állítja —
   * ezt az ismételt szkennelés nem írja felül.
   */
  async rematch(
    user: AuthenticatedUser,
    titleId: string,
    imdbId: string,
  ): Promise<TitleDetailDto> {
    this.assertMetadataConfigured();
    const title = await this.prisma.mediaTitle.findUnique({
      where: { id: titleId },
      select: {
        id: true,
        kind: true,
        posterKey: true,
        library: { select: { ownerId: true } },
      },
    });
    if (!title) {
      throw new NotFoundException('A cím nem található.');
    }
    if (title.library.ownerId !== user.userId) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a könyvtárhoz.');
    }

    const found = await this.omdb.findByImdbId(imdbId);
    if (!found) {
      throw new NotFoundException(
        'A megadott azonosítóhoz nem található adat.',
      );
    }

    await this.prisma.mediaTitle.update({
      where: { id: titleId },
      data: {
        ...(await this.scanner.titleFieldsFrom(found)),
        matchStatus: 'MANUAL',
      },
    });
    // A korábbi borító egy másik műhöz tartozott — ne maradjon árván a lemezen.
    if (title.posterKey) {
      await this.storage.delete(title.posterKey);
    }
    if (title.kind === 'SERIES') {
      await this.scanner.enrichSeriesEpisodes(titleId, found.imdbId);
    }
    return this.getTitle(user, titleId);
  }

  /**
   * Az epizód-leírás késleltetett betöltése (10.4 alfejezet): a szkennelés
   * évadonként egyetlen kérésből tölti fel az epizódok címét és értékelését, a
   * részletes leírást viszont csak akkor kérjük le, amikor a felhasználó
   * ténylegesen megnyitja az epizódot — és onnantól tároljuk.
   */
  async loadEpisodePlot(
    user: AuthenticatedUser,
    episodeId: string,
  ): Promise<EpisodeDto> {
    const episode = await this.prisma.mediaEpisode.findUnique({
      where: { id: episodeId },
      include: {
        title: {
          select: { imdbId: true, library: { select: { ownerId: true } } },
        },
      },
    });
    if (!episode) {
      throw new NotFoundException('Az epizód nem található.');
    }
    if (episode.title.library.ownerId !== user.userId) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a könyvtárhoz.');
    }

    if (
      episode.plot === null &&
      episode.title.imdbId &&
      this.omdb.isConfigured()
    ) {
      const details = await this.omdb.getEpisode(
        episode.title.imdbId,
        episode.season,
        episode.episode,
      );
      if (details?.plot) {
        const updated = await this.prisma.mediaEpisode.update({
          where: { id: episodeId },
          data: { plot: details.plot },
        });
        return toEpisodeDto(updated);
      }
    }
    return toEpisodeDto(episode);
  }

  private assertMetadataConfigured(): void {
    if (!this.omdb.isConfigured()) {
      throw new ServiceUnavailableException(
        'A metaadat-szolgáltatás nincs beállítva (hiányzó OMDB_API_KEY).',
      );
    }
  }

  private async assertOwnedLibrary(
    user: AuthenticatedUser,
    libraryId: string,
  ): Promise<{
    id: string;
    kind: MediaKind;
    folderId: string;
    ownerId: string;
  }> {
    const library = await this.prisma.mediaLibrary.findUnique({
      where: { id: libraryId },
      select: { id: true, kind: true, folderId: true, ownerId: true },
    });
    if (!library) {
      throw new NotFoundException('A könyvtár nem található.');
    }
    if (library.ownerId !== user.userId) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a könyvtárhoz.');
    }
    return library;
  }
}

interface LibraryRow {
  id: string;
  name: string;
  kind: MediaKind;
  folderId: string;
  lastScanAt: Date | null;
  folder: { name: string } | null;
  _count: { titles: number };
}

function toLibraryDto(library: LibraryRow): LibraryDto {
  return {
    id: library.id,
    name: library.name,
    kind: library.kind,
    folderId: library.folderId,
    folderName: library.folder?.name ?? null,
    lastScanAt: library.lastScanAt,
    titleCount: library._count.titles,
  };
}

interface TitleRow {
  id: string;
  kind: MediaKind;
  title: string;
  year: string | null;
  imdbRating: number | null;
  matchStatus: string;
  posterKey: string | null;
  file: { id: string; thumbnailKey: string | null } | null;
  episodes: { file: { id: string; thumbnailKey: string | null } }[];
  _count: { episodes: number };
}

/**
 * Az OMDb nem szolgáltat fekvő háttérképet, ezért a kiemelt sáv hátteréhez a
 * *saját* videóból generált képkockát használjuk (10.7 alfejezet) — ehhez a
 * kliensnek tudnia kell, melyik fájl miniatűrjét kérje le.
 */
function toTitleSummary(title: TitleRow): TitleSummaryDto {
  const backdropSource =
    title.file?.thumbnailKey != null
      ? title.file
      : (title.episodes.find((episode) => episode.file.thumbnailKey !== null)
          ?.file ?? null);

  return {
    id: title.id,
    kind: title.kind,
    title: title.title,
    year: title.year,
    imdbRating: title.imdbRating,
    matchStatus: title.matchStatus,
    hasPoster: title.posterKey !== null,
    fileId: title.file?.id ?? null,
    backdropFileId: backdropSource?.id ?? null,
    episodeCount: title._count.episodes,
  };
}

interface EpisodeRow {
  id: string;
  season: number;
  episode: number;
  name: string | null;
  plot: string | null;
  airDate: string | null;
  imdbRating: number | null;
  fileId: string;
}

function toEpisodeDto(episode: EpisodeRow): EpisodeDto {
  return {
    id: episode.id,
    season: episode.season,
    episode: episode.episode,
    name: episode.name,
    plot: episode.plot,
    airDate: episode.airDate,
    imdbRating: episode.imdbRating,
    fileId: episode.fileId,
  };
}
