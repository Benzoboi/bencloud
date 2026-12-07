import {
  BadRequestException,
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
  type AudioTrackInfo,
} from '../media/media.service';
import { FileSummaryDto, serializeFileSummary } from '../common/serialize-file';
import { buildCopyName } from '../common/copy-name';
import { UpdateFileDto } from './dto/update-file.dto';
import { ListFilesQueryDto } from './dto/list-files-query.dto';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { describeFileType, type FileKind } from './file-type';
import {
  probeMediaMetadata,
  type MediaTechnicalInfo,
  type PhotoInfo,
} from '../media/media-metadata';
import { loadFolderPath, type FolderPathSegment } from '../common/folder-path';
import { takenAtRangeFilter } from './date-range-filter';

export interface FileListPage {
  files: FileSummaryDto[];
  page: number;
  pageSize: number;
  total: number;
}

/**
 * A fájlinformációs panel adatai (11.3 alfejezet). A technikai (`media`) és a
 * fényképezési (`photo`) adatok nincsenek az adatbázisban: lekérdezéskor,
 * igény szerint olvassuk ki őket a fájlból.
 */
export interface FileDetailsDto {
  id: string;
  name: string;
  extension: string | null;
  kind: FileKind;
  typeLabel: string;
  mimeType: string;
  sizeBytes: string;
  createdAt: Date;
  updatedAt: Date;
  /** A tartalmazó mappa teljes útvonala a gyökértől, a tartalmazó mappával bezárólag. */
  location: FolderPathSegment[];
  owner: { id: string; username: string };
  media: MediaTechnicalInfo | null;
  photo: PhotoInfo | null;
}

export interface RawFile {
  id: string;
  name: string;
  folderId: string;
  ownerId: string;
  mimeType: string;
  sizeBytes: bigint;
  storageKey: string;
  thumbnailKey: string | null;
  audioTracks: AudioTrackInfo[] | null;
  createdAt: Date;
  updatedAt: Date;
}

const MAX_NAME_LENGTH = 255;

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly storage: StorageService,
    private readonly media: MediaService,
  ) {}

  /**
   * A `folderId`-hoz tartozó EDIT jogosultságot a hívó kontrollerben a
   * `ResourceAccessGuard` (`@RequireAccess`) már ellenőrizte — ez a metódus
   * kizárólag a Multer által ideiglenesen lemezre írt fájlt fogadja örökbe
   * a végleges tárolási kulcs alá, majd létrehozza a `FILE` rekordot.
   */
  async upload(
    user: AuthenticatedUser,
    folderId: string,
    multerFile: Express.Multer.File,
  ): Promise<FileSummaryDto> {
    if (!multerFile) {
      throw new BadRequestException('Nincs feltöltött fájl.');
    }
    const originalName = multerFile.originalname?.trim();
    if (!originalName) {
      throw new BadRequestException('A fájlnév nem lehet üres.');
    }
    if (originalName.length > MAX_NAME_LENGTH) {
      throw new BadRequestException(
        `A fájlnév túl hosszú (legfeljebb ${MAX_NAME_LENGTH} karakter).`,
      );
    }

    const storageKey = this.storage.buildKey(originalName, 'originals');
    const sizeBytes = await this.storage.adopt(multerFile.path, storageKey);

    const file = await this.prisma.file.create({
      data: {
        name: originalName,
        folderId,
        ownerId: user.userId,
        mimeType: multerFile.mimetype,
        sizeBytes: BigInt(sizeBytes),
        storageKey,
      },
    });

    this.media.generateThumbnailAsync({
      id: file.id,
      mimeType: file.mimeType,
      storageKey: file.storageKey,
    });
    if (file.mimeType.startsWith('video/')) {
      this.media.detectAudioTracksAsync({
        id: file.id,
        storageKey: file.storageKey,
      });
    }
    if (file.mimeType.startsWith('image/')) {
      this.media.detectTakenAtAsync({
        id: file.id,
        storageKey: file.storageKey,
      });
    }

    return serializeFileSummary(file);
  }

  /**
   * A Galéria (/gallery) és Filmek (/movies) frontend-oldalak mappától
   * független, teljes könyvtárat átfogó listázásához (9. fejezet
   * kiegészítés). Kizárólag a hívó felhasználó saját (`ownerId`) fájljait
   * adja vissza, a lomtárban lévőket nem (12.4 alfejezet) — a megosztott (nem
   * saját) fájlok böngészésére a "Megosztva velem" nézet szolgál (12.2 alfejezet).
   */
  async listMine(
    user: AuthenticatedUser,
    query: ListFilesQueryDto,
  ): Promise<FileListPage> {
    const where = {
      ownerId: user.userId,
      deletedAt: null,
      ...(query.type ? { mimeType: { startsWith: `${query.type}/` } } : {}),
      ...(query.q
        ? { name: { contains: query.q, mode: 'insensitive' as const } }
        : {}),
      ...takenAtRangeFilter(query.takenFrom, query.takenTo),
    };
    const skip = (query.page - 1) * query.pageSize;
    const [files, total] = await Promise.all([
      this.prisma.file.findMany({
        where,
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
      this.prisma.file.count({ where }),
    ]);
    return {
      files: files.map(serializeFileSummary),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async findOne(fileId: string): Promise<FileSummaryDto> {
    return serializeFileSummary(await this.findRawOrThrow(fileId));
  }

  async findRawOrThrow(fileId: string): Promise<RawFile> {
    const file = await this.prisma.file.findUnique({ where: { id: fileId } });
    if (!file) {
      throw new NotFoundException('A fájl nem található.');
    }
    return {
      ...file,
      audioTracks: file.audioTracks as AudioTrackInfo[] | null,
    };
  }

  /**
   * Fájlinformációk a helyi menü "Információ" panelje számára (11.3 alfejezet).
   *
   * A felbontás, a videóhossz, a kodekek és az EXIF-adatok szándékosan nem a
   * feltöltéskor kerülnek adatbázisba, hanem lekérdezéskor olvassuk ki őket a
   * fájl fejlécéből. A panelt ritkán nyitják meg, így nincs szükség migrációra
   * és tárolt redundanciára, a korábban feltöltött fájlok pedig azonnal teljes
   * információt kapnak.
   */
  async getDetails(fileId: string): Promise<FileDetailsDto> {
    const file = await this.prisma.file.findUnique({
      where: { id: fileId },
      include: { owner: { select: { id: true, username: true } } },
    });
    if (!file) {
      throw new NotFoundException('A fájl nem található.');
    }
    const type = describeFileType(file.name, file.mimeType);
    const [location, metadata] = await Promise.all([
      loadFolderPath(this.prisma, file.folderId),
      probeMediaMetadata(
        this.storage.toAbsolutePath(file.storageKey),
        type.kind,
      ),
    ]);
    return {
      id: file.id,
      name: file.name,
      extension: type.extension,
      kind: type.kind,
      typeLabel: type.typeLabel,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes.toString(),
      createdAt: file.createdAt,
      updatedAt: file.updatedAt,
      location,
      owner: file.owner,
      media: metadata.media,
      photo: metadata.photo,
    };
  }

  async update(
    user: AuthenticatedUser,
    fileId: string,
    dto: UpdateFileDto,
  ): Promise<FileSummaryDto> {
    await this.findRawOrThrow(fileId);

    if (dto.folderId !== undefined) {
      await this.assertFolderEditAccess(user, dto.folderId);
    }

    const updated = await this.prisma.file.update({
      where: { id: fileId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.folderId !== undefined ? { folderId: dto.folderId } : {}),
      },
    });
    return serializeFileSummary(updated);
  }

  /**
   * Fájl másolása egy (esetleg másik) mappába (12.5 alfejezet). A forrás fájl
   * bájtjait ténylegesen megkettőzi a tárolón — a másolat egy önálló, a
   * forrástól független `File` rekord, saját tárolási kulccsal —, és mindig a
   * *hívó* felhasználó tulajdonába kerül, akkor is, ha a forrás egy megosztott
   * fájl. Ez ugyanaz a viselkedés, mint a Google Drive-ban: egy megosztott
   * fájl saját Drive-ba másolt példánya a másoló felhasználóé lesz.
   *
   * A miniatűrt és a hangsáv-adatokat nem másoljuk közvetlenül, hanem a
   * feltöltéshez hasonlóan újra elő állíttatjuk a `MediaService`-szel — ez
   * kevesebb egyedi eset kezelését igényli, mint a lemezen lévő miniatűr fájl
   * párhuzamos másolása.
   */
  async copy(
    user: AuthenticatedUser,
    fileId: string,
    targetFolderId: string,
  ): Promise<FileSummaryDto> {
    const source = await this.findRawOrThrow(fileId);
    await this.assertFolderEditAccess(user, targetFolderId);

    const newName = buildCopyName(source.name);
    const newStorageKey = this.storage.buildKey(newName, 'originals');
    await this.storage.write(
      newStorageKey,
      this.storage.createReadStream(source.storageKey),
    );
    const sizeBytes = await this.storage.getSize(newStorageKey);

    const copy = await this.prisma.file.create({
      data: {
        name: newName,
        folderId: targetFolderId,
        ownerId: user.userId,
        mimeType: source.mimeType,
        sizeBytes: BigInt(sizeBytes),
        storageKey: newStorageKey,
      },
    });

    this.media.generateThumbnailAsync({
      id: copy.id,
      mimeType: copy.mimeType,
      storageKey: copy.storageKey,
    });
    if (copy.mimeType.startsWith('video/')) {
      this.media.detectAudioTracksAsync({
        id: copy.id,
        storageKey: copy.storageKey,
      });
    }

    return serializeFileSummary(copy);
  }

  /**
   * Lomtárba helyezés (12.4 alfejezet): a fájl fizikai tartalma és adatbázis-sora
   * megmarad, csak `deletedAt`-et kap — a listázó lekérdezések (`listMine`,
   * `FoldersService.listContents` stb.) ettől kezdve nem mutatják. Idempotens:
   * egy már lomtárban lévő fájl ismételt törlése nem hiba.
   */
  async trash(fileId: string): Promise<void> {
    await this.findRawOrThrow(fileId);
    await this.prisma.file.updateMany({
      where: { id: fileId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }

  /**
   * Visszaállítás a lomtárból. Ha a tartalmazó mappa (vagy annak bármely
   * felmenője) is lomtárban van, azokat is visszaállítja — különben a fájl
   * technikailag "aktív" lenne, de a normál böngészésben soha nem érnénk el,
   * mert a mappalánc valamelyik tagja rejtve maradna (12.4 alfejezet).
   */
  async restore(fileId: string): Promise<void> {
    const file = await this.findRawOrThrow(fileId);
    await this.prisma.$executeRaw`
      WITH RECURSIVE ancestors AS (
        SELECT id, "parentId" FROM "Folder" WHERE id = ${file.folderId}
        UNION ALL
        SELECT f.id, f."parentId" FROM "Folder" f INNER JOIN ancestors a ON f.id = a."parentId"
      )
      UPDATE "Folder" SET "deletedAt" = NULL WHERE id IN (SELECT id FROM ancestors)
    `;
    await this.prisma.file.update({
      where: { id: fileId },
      data: { deletedAt: null },
    });
  }

  /**
   * Végleges törlés — csak a lomtárban lévő fájlokra engedélyezett (12.4
   * alfejezet), hogy a véletlen, visszavonhatatlan törlés elé mindig a lomtár
   * kerüljön köztes lépésként. A tényleges fizikai/adatbázis-törlés ugyanaz a
   * logika, mint korábban a közvetlen törlésnél.
   */
  async purge(fileId: string): Promise<void> {
    const file = await this.prisma.file.findUnique({ where: { id: fileId } });
    if (!file) {
      throw new NotFoundException('A fájl nem található.');
    }
    if (!file.deletedAt) {
      throw new ConflictException(
        'A fájl végleges törléséhez előbb a lomtárba kell helyezni.',
      );
    }
    await this.purgeInternal({
      ...file,
      audioTracks: file.audioTracks as AudioTrackInfo[] | null,
    });
  }

  /** A törlés fizikai/adatbázis-műveletei — a lomtár-ellenőrzés nélkül, hogy a mappa-kaszkád (FoldersService) is hívhassa. */
  async purgeInternal(file: RawFile): Promise<void> {
    await this.storage.delete(file.storageKey);
    if (file.thumbnailKey) {
      await this.storage.delete(file.thumbnailKey);
    }
    // Filmként indexelt fájlnál a MediaTitle a fájllal együtt kaszkádolva törlődik,
    // a helyben tárolt borítója viszont nem (10. fejezet).
    const movieTitle = await this.prisma.mediaTitle.findUnique({
      where: { fileId: file.id },
      select: { posterKey: true },
    });
    if (movieTitle?.posterKey) {
      await this.storage.delete(movieTitle.posterKey);
    }
    // A hangsáv-remux gyorsítótár variánsai (MediaService.resolveStreamSource) sosem
    // szerepelnek a File rekordban, ezért itt kell explicit módon eltávolítani őket —
    // különben árván maradnának a lemezen a fájl törlése után.
    const trackCount = file.audioTracks?.length ?? 0;
    for (let audioIndex = 1; audioIndex < trackCount; audioIndex += 1) {
      await this.storage.delete(audioVariantKey(file.id, audioIndex));
    }
    // Az univerzális lejátszáshoz esetlegesen elkészült variáns (13. fejezet
    // kiegészítés) — a `delete` idempotens, nem hiba, ha sosem készült el.
    await this.storage.delete(playableVideoKey(file.id));
    await this.prisma.file.delete({ where: { id: file.id } });
  }

  /**
   * A fájl áthelyezése (mappa-módosítás) a cél mappára nézve EDIT
   * jogosultságot igényel — ellentétben a mappák áthelyezésével (7.7/8.
   * fejezet), ez itt nincs a tulajdonosra korlátozva, mivel egy fájl
   * mozgatása (szemben egy teljes al-fa átstrukturálásával) nem hordoz
   * hasonló, kaszkádozó hatáskört. A jogosultság-ellenőrzés a közvetlen ÉS az
   * örökölt (felmenő mappán keresztüli) megosztást is figyelembe veszi (12.1
   * alfejezet), mert a cél mappa azonosítója a kérés törzséből érkezik, amit
   * a `ResourceAccessGuard` deklaratív `@RequireAccess`-e nem tud lefedni.
   */
  private async assertFolderEditAccess(
    user: AuthenticatedUser,
    folderId: string,
  ): Promise<void> {
    const allowed = await this.permissions.hasFolderAccess(
      user.userId,
      folderId,
      'EDIT',
    );
    if (!allowed) {
      throw new ForbiddenException('Nincs jogosultságod a célmappához.');
    }
  }
}
