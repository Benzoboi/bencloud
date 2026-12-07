import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';
import { StorageService } from '../storage/storage.service';
import {
  MediaService,
  audioVariantKey,
  playableVideoKey,
} from '../media/media.service';
import { BrowseQueryDto } from '../common/browse-query.dto';
import { FileSummaryDto, serializeFileSummary } from '../common/serialize-file';
import type { FolderColor } from '../../generated/prisma/enums';
import { buildCopyName } from '../common/copy-name';
import { CreateFolderDto } from './dto/create-folder.dto';
import { UpdateFolderDto } from './dto/update-folder.dto';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { loadFolderPath, type FolderPathSegment } from '../common/folder-path';

export interface FolderSummary {
  id: string;
  name: string;
  parentId: string | null;
  ownerId: string;
  color: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FolderContents {
  folders: FolderSummary[];
  files: FileSummaryDto[];
  page: number;
  pageSize: number;
  totalFolders: number;
  totalFiles: number;
}

/** A mappainformációs panel adatai (11.3 alfejezet). */
export interface FolderDetailsDto {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  /** A szülőmappák útvonala a gyökértől; magát a mappát nem tartalmazza. */
  location: FolderPathSegment[];
  owner: { id: string; username: string };
  /** Az összes közvetlen és közvetett almappa száma. */
  subfolderCount: number;
  /** A teljes részfában lévő fájlok száma. */
  fileCount: number;
  totalSizeBytes: string;
}

@Injectable()
export class FoldersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly storage: StorageService,
    private readonly media: MediaService,
  ) {}

  async create(
    user: AuthenticatedUser,
    dto: CreateFolderDto,
  ): Promise<FolderSummary> {
    if (dto.parentId) {
      await this.assertAccess(user, dto.parentId, 'EDIT');
    }
    return this.prisma.folder.create({
      data: {
        name: dto.name.trim(),
        parentId: dto.parentId ?? null,
        ownerId: user.userId,
      },
    });
  }

  async findByIdOrThrow(folderId: string): Promise<FolderSummary> {
    const folder = await this.prisma.folder.findUnique({
      where: { id: folderId },
    });
    if (!folder) {
      throw new NotFoundException('A mappa nem található.');
    }
    return folder;
  }

  /**
   * Mappainformációk: a részfa almappáinak és fájljainak száma, valamint teljes
   * mérete. Ugyanaz a rekurzív CTE-alapú részfa-bejárás, amelyet a törlés is
   * használ; a törlés megerősítő ablaka is ebből mutatja, mennyi tartalom vész el.
   */
  async getDetails(folderId: string): Promise<FolderDetailsDto> {
    const folder = await this.prisma.folder.findUnique({
      where: { id: folderId },
      include: { owner: { select: { id: true, username: true } } },
    });
    if (!folder) {
      throw new NotFoundException('A mappa nem található.');
    }
    const [location, stats] = await Promise.all([
      folder.parentId
        ? loadFolderPath(this.prisma, folder.parentId)
        : Promise.resolve<FolderPathSegment[]>([]),
      this.prisma.$queryRaw<
        Array<{ subfolderCount: number; fileCount: number; totalSize: string }>
      >`
        WITH RECURSIVE subtree AS (
          SELECT id FROM "Folder" WHERE id = ${folderId}
          UNION ALL
          SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id
        )
        SELECT
          ((SELECT count(*) FROM subtree) - 1)::int AS "subfolderCount",
          (SELECT count(*) FROM "File" WHERE "folderId" IN (SELECT id FROM subtree))::int AS "fileCount",
          (SELECT coalesce(sum("sizeBytes"), 0) FROM "File" WHERE "folderId" IN (SELECT id FROM subtree))::text AS "totalSize"
      `,
    ]);
    const [counts] = stats;
    return {
      id: folder.id,
      name: folder.name,
      createdAt: folder.createdAt,
      updatedAt: folder.updatedAt,
      location,
      owner: folder.owner,
      subfolderCount: counts.subfolderCount,
      fileCount: counts.fileCount,
      totalSizeBytes: counts.totalSize,
    };
  }

  /** A felhasználó saját gyökérszintű (parentId = null) mappáit adja vissza — a séma szerint fájl sosem élhet mappa nélkül, így a gyökérben kizárólag mappák listázhatók. A lomtárban lévő mappák nem jelennek meg (12.4 alfejezet). */
  async listRoot(
    user: AuthenticatedUser,
    query: BrowseQueryDto,
  ): Promise<{
    folders: FolderSummary[];
    page: number;
    pageSize: number;
    totalFolders: number;
  }> {
    const where = { ownerId: user.userId, parentId: null, deletedAt: null };
    const skip = (query.page - 1) * query.pageSize;
    const [folders, totalFolders] = await Promise.all([
      this.prisma.folder.findMany({
        where,
        orderBy: this.folderOrderBy(query),
        skip,
        take: query.pageSize,
      }),
      this.prisma.folder.count({ where }),
    ]);
    return {
      folders,
      page: query.page,
      pageSize: query.pageSize,
      totalFolders,
    };
  }

  /**
   * Egy mappa tartalmát (al-mappák + fájlok) adja vissza, lapozva (NFR-6) és
   * rendezve (12.7 alfejezet). Egyszerűsítés: a két lista (mappák, fájlok)
   * egymástól függetlenül, azonos `page`/`pageSize` ablakkal lapozódik —
   * nincs egységes, kurzoralapú lapozás a kétféle entitás között, mert ez a
   * home-szerver méretskálán (legfeljebb néhány száz elem/mappa, NFR-6) nem
   * indokolt komplexitást jelentene. A lomtárban lévő elemek nem jelennek meg.
   */
  async listContents(
    folderId: string,
    query: BrowseQueryDto,
  ): Promise<FolderContents> {
    const skip = (query.page - 1) * query.pageSize;
    const folderWhere = { parentId: folderId, deletedAt: null };
    const fileWhere = { folderId, deletedAt: null };
    const [folders, totalFolders, files, totalFiles] = await Promise.all([
      this.prisma.folder.findMany({
        where: folderWhere,
        orderBy: this.folderOrderBy(query),
        skip,
        take: query.pageSize,
      }),
      this.prisma.folder.count({ where: folderWhere }),
      this.prisma.file.findMany({
        where: fileWhere,
        orderBy: { [query.sortBy]: query.sortDir },
        skip,
        take: query.pageSize,
        select: {
          id: true,
          name: true,
          mimeType: true,
          sizeBytes: true,
          thumbnailKey: true,
          ownerId: true,
          createdAt: true,
        },
      }),
      this.prisma.file.count({ where: fileWhere }),
    ]);
    return {
      folders,
      files: files.map(serializeFileSummary),
      page: query.page,
      pageSize: query.pageSize,
      totalFolders,
      totalFiles,
    };
  }

  /** Mappának nincs `sizeBytes` mezője — méret szerinti rendezés kérésekor névre esünk vissza (12.7 alfejezet, dokumentált egyszerűsítés). */
  private folderOrderBy(
    query: BrowseQueryDto,
  ): { name: 'asc' | 'desc' } | { createdAt: 'asc' | 'desc' } {
    if (query.sortBy === 'createdAt') {
      return { createdAt: query.sortDir };
    }
    return { name: query.sortDir };
  }

  async update(
    user: AuthenticatedUser,
    folderId: string,
    dto: UpdateFolderDto,
  ): Promise<FolderSummary> {
    const folder = await this.findByIdOrThrow(folderId);

    // Az átnevezés és a szín módosítása bárkinek elérhető, akinek EDIT jogosultsága
    // van (guard szinten már ellenőrizve). Az áthelyezés (parentId módosítás)
    // ugyanakkor a teljes mappafát átstrukturálja, ezért ezt tudatosan a
    // tulajdonosra korlátozzuk.
    if (dto.parentId !== undefined) {
      if (folder.ownerId !== user.userId) {
        throw new ForbiddenException(
          'Csak a mappa tulajdonosa helyezheti át azt.',
        );
      }
      if (dto.parentId !== null) {
        await this.assertAccess(user, dto.parentId, 'EDIT');
        await this.assertNotCyclic(folderId, dto.parentId);
      }
    }

    return this.prisma.folder.update({
      where: { id: folderId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
        ...(dto.color !== undefined ? { color: dto.color } : {}),
      },
    });
  }

  /**
   * Mappa másolása egy (esetleg másik) szülő alá, teljes tartalmával együtt
   * (12.5 alfejezet). Csak a legfelső, most létrehozott mappa kapja a
   * "(másolat)" jelölést a nevében — a beágyazott elemek az eredeti nevüket
   * őrzik, ahogy a Google Drive-ban is. A tulajdonos mindig a másolást végző
   * felhasználó lesz, akkor is, ha a forrás megosztott mappa (lásd
   * `FilesService.copy`).
   *
   * Egyszerűsítés: a másolás szinkron módon, a HTTP-kérésen belül fut — nem
   * háttérfolyamat, mint a médiakönyvtár szkennelése (10.4 alfejezet). Egy
   * otthoni szerver méretskáláján (NFR-6) lévő mappáknál ez elfogadható; egy
   * nagyon nagy (több száz fájlos) mappa másolása ennek megfelelően
   * hosszabb ideig tarthat, ameddig a kérés válaszra vár.
   */
  async copy(
    user: AuthenticatedUser,
    folderId: string,
    targetParentId: string | null,
  ): Promise<FolderSummary> {
    const source = await this.findByIdOrThrow(folderId);
    if (targetParentId) {
      await this.assertAccess(user, targetParentId, 'EDIT');
    }
    return this.copySubtree(
      user.userId,
      source,
      buildCopyName(source.name),
      targetParentId,
    );
  }

  private async copySubtree(
    ownerId: string,
    source: FolderSummary,
    name: string,
    parentId: string | null,
  ): Promise<FolderSummary> {
    const created = await this.prisma.folder.create({
      data: {
        name,
        parentId,
        ownerId,
        color: source.color as FolderColor | null,
      },
    });

    const [childFolders, childFiles] = await Promise.all([
      this.prisma.folder.findMany({
        where: { parentId: source.id, deletedAt: null },
      }),
      this.prisma.file.findMany({
        where: { folderId: source.id, deletedAt: null },
      }),
    ]);

    for (const file of childFiles) {
      const newStorageKey = this.storage.buildKey(file.name, 'originals');
      await this.storage.write(
        newStorageKey,
        this.storage.createReadStream(file.storageKey),
      );
      const sizeBytes = await this.storage.getSize(newStorageKey);
      const copiedFile = await this.prisma.file.create({
        data: {
          name: file.name,
          folderId: created.id,
          ownerId,
          mimeType: file.mimeType,
          sizeBytes: BigInt(sizeBytes),
          storageKey: newStorageKey,
        },
      });
      this.media.generateThumbnailAsync({
        id: copiedFile.id,
        mimeType: copiedFile.mimeType,
        storageKey: copiedFile.storageKey,
      });
      if (copiedFile.mimeType.startsWith('video/')) {
        this.media.detectAudioTracksAsync({
          id: copiedFile.id,
          storageKey: copiedFile.storageKey,
        });
      }
    }

    for (const child of childFolders) {
      await this.copySubtree(ownerId, child, child.name, created.id);
    }

    return created;
  }

  /**
   * Lomtárba helyezés (12.4 alfejezet): a mappa és a teljes részfája (almappák
   * és fájlok) `deletedAt`-et kap. A `COALESCE` miatt egy már korábban,
   * önállóan lomtárba helyezett beágyazott elem megőrzi az eredeti törlési
   * időbélyegét — csak azok kapják az új időpontot, amik eddig aktívak voltak.
   */
  async trash(folderId: string): Promise<void> {
    await this.findByIdOrThrow(folderId);
    await this.prisma.$executeRaw`
      WITH RECURSIVE subtree AS (
        SELECT id FROM "Folder" WHERE id = ${folderId}
        UNION ALL
        SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id
      )
      UPDATE "Folder" SET "deletedAt" = COALESCE("deletedAt", NOW()) WHERE id IN (SELECT id FROM subtree)
    `;
    await this.prisma.$executeRaw`
      WITH RECURSIVE subtree AS (
        SELECT id FROM "Folder" WHERE id = ${folderId}
        UNION ALL
        SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id
      )
      UPDATE "File" SET "deletedAt" = COALESCE("deletedAt", NOW()) WHERE "folderId" IN (SELECT id FROM subtree)
    `;
  }

  /**
   * Visszaállítás a lomtárból: a mappa teljes részfáját (almappák és fájlok) és
   * az összes felmenőjét is visszaállítja, hogy az elem biztosan elérhető
   * legyen a normál böngészésben (ugyanaz az elv, mint `FilesService.restore`-nál).
   */
  async restore(folderId: string): Promise<void> {
    const folder = await this.findByIdOrThrow(folderId);
    if (folder.parentId) {
      await this.prisma.$executeRaw`
        WITH RECURSIVE ancestors AS (
          SELECT id, "parentId" FROM "Folder" WHERE id = ${folder.parentId}
          UNION ALL
          SELECT f.id, f."parentId" FROM "Folder" f INNER JOIN ancestors a ON f.id = a."parentId"
        )
        UPDATE "Folder" SET "deletedAt" = NULL WHERE id IN (SELECT id FROM ancestors)
      `;
    }
    await this.prisma.$executeRaw`
      WITH RECURSIVE subtree AS (
        SELECT id FROM "Folder" WHERE id = ${folderId}
        UNION ALL
        SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id
      )
      UPDATE "Folder" SET "deletedAt" = NULL WHERE id IN (SELECT id FROM subtree)
    `;
    await this.prisma.$executeRaw`
      WITH RECURSIVE subtree AS (
        SELECT id FROM "Folder" WHERE id = ${folderId}
        UNION ALL
        SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id
      )
      UPDATE "File" SET "deletedAt" = NULL WHERE "folderId" IN (SELECT id FROM subtree)
    `;
  }

  /**
   * Végleges törlés — csak a lomtárban lévő mappákra engedélyezett (12.4
   * alfejezet). A Prisma séma `onDelete: Cascade` szabálya az adatbázis-sorokat
   * (al-mappák, fájl-metaadatok) automatikusan törli, de a fizikai lemezes
   * tartalmat (eredeti fájlok + miniatűrök) nem — ezért előbb egy rekurzív
   * CTE-vel összegyűjtjük a teljes részfa alatti fájlok tárolási kulcsait, és a
   * `StorageService`-en keresztül eltávolítjuk azokat, mielőtt az adatbázis-
   * szintű törlés (és annak kaszkádja) lefutna.
   */
  async purge(folderId: string): Promise<void> {
    const folder = await this.prisma.folder.findUnique({
      where: { id: folderId },
    });
    if (!folder) {
      throw new NotFoundException('A mappa nem található.');
    }
    if (!folder.deletedAt) {
      throw new ConflictException(
        'A mappa végleges törléséhez előbb a lomtárba kell helyezni.',
      );
    }

    const files = await this.prisma.$queryRaw<
      Array<{
        id: string;
        storageKey: string;
        thumbnailKey: string | null;
        audioTracks: unknown;
      }>
    >`
      WITH RECURSIVE subtree AS (
        SELECT id FROM "Folder" WHERE id = ${folderId}
        UNION ALL
        SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id
      )
      SELECT "id", "storageKey", "thumbnailKey", "audioTracks" FROM "File" WHERE "folderId" IN (SELECT id FROM subtree)
    `;

    await Promise.all(
      files.flatMap((file) => {
        const deletions = [this.storage.delete(file.storageKey)];
        if (file.thumbnailKey) {
          deletions.push(this.storage.delete(file.thumbnailKey));
        }
        // Lásd FilesService.purgeInternal: a hangsáv-remux gyorsítótár variánsait is takarítani kell.
        const trackCount = Array.isArray(file.audioTracks)
          ? file.audioTracks.length
          : 0;
        for (let audioIndex = 1; audioIndex < trackCount; audioIndex += 1) {
          deletions.push(
            this.storage.delete(audioVariantKey(file.id, audioIndex)),
          );
        }
        deletions.push(this.storage.delete(playableVideoKey(file.id)));
        return deletions;
      }),
    );

    // A részfában lévő filmek címei, illetve a részfára épülő könyvtárak (és azok
    // összes címe) kaszkádolva törlődnek — a helyben tárolt borítóik viszont nem
    // (10. fejezet), ezért azokat is itt kell eltávolítani.
    const posters = await this.prisma.$queryRaw<Array<{ posterKey: string }>>`
      WITH RECURSIVE subtree AS (
        SELECT id FROM "Folder" WHERE id = ${folderId}
        UNION ALL
        SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id
      )
      SELECT t."posterKey" FROM "MediaTitle" t
      WHERE t."posterKey" IS NOT NULL
        AND (
          t."fileId" IN (SELECT id FROM "File" WHERE "folderId" IN (SELECT id FROM subtree))
          OR t."libraryId" IN (SELECT id FROM "MediaLibrary" WHERE "folderId" IN (SELECT id FROM subtree))
        )
    `;
    await Promise.all(
      posters.map(({ posterKey }) => this.storage.delete(posterKey)),
    );

    await this.prisma.folder.delete({ where: { id: folderId } });
  }

  /**
   * Lomtárban lévő, saját gyökér-elemek listája (12.4 alfejezet): csak azok a
   * mappák/fájlok, amelyeknek a szülője NEM lomtárban van — egy lomtárba
   * helyezett mappa belsejét (kaszkádból eredő) nem listázzuk külön-külön,
   * ahogy a Google Drive lomtára is csak a kifejezetten törölt legfelső
   * elemeket mutatja, nem minden beágyazott fájlt egyenként.
   */
  async listTrash(
    userId: string,
  ): Promise<{ folders: FolderSummary[]; files: FileSummaryDto[] }> {
    const [folders, files] = await Promise.all([
      this.prisma.folder.findMany({
        where: {
          ownerId: userId,
          deletedAt: { not: null },
          OR: [{ parentId: null }, { parent: { deletedAt: null } }],
        },
        orderBy: { deletedAt: 'desc' },
      }),
      this.prisma.file.findMany({
        where: {
          ownerId: userId,
          deletedAt: { not: null },
          folder: { deletedAt: null },
        },
        orderBy: { deletedAt: 'desc' },
        select: {
          id: true,
          name: true,
          mimeType: true,
          sizeBytes: true,
          thumbnailKey: true,
          ownerId: true,
          createdAt: true,
        },
      }),
    ]);
    return { folders, files: files.map(serializeFileSummary) };
  }

  private async assertAccess(
    user: AuthenticatedUser,
    folderId: string,
    required: 'VIEW' | 'EDIT',
  ): Promise<void> {
    const allowed = await this.permissions.hasFolderAccess(
      user.userId,
      folderId,
      required,
    );
    if (!allowed) {
      throw new ForbiddenException('Nincs jogosultságod ehhez a mappához.');
    }
  }

  /** Megakadályozza, hogy egy mappa a saját (közvetlen vagy közvetett) al-mappájába kerüljön áthelyezésre, ami körkörös hivatkozást — és ezáltal végtelen ciklust a fa bejárásakor/törlésekor — eredményezne. */
  private async assertNotCyclic(
    folderId: string,
    newParentId: string,
  ): Promise<void> {
    let current: string | null = newParentId;
    while (current) {
      if (current === folderId) {
        throw new ConflictException(
          'Egy mappa nem helyezhető át a saját al-mappájába.',
        );
      }
      const parent: { parentId: string | null } | null =
        await this.prisma.folder.findUnique({
          where: { id: current },
          select: { parentId: true },
        });
      current = parent?.parentId ?? null;
    }
  }
}
