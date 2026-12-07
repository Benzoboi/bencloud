import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PaginationQueryDto } from '../common/pagination.dto';
import { FileSummaryDto, serializeFileSummary } from '../common/serialize-file';
import type { FolderSummary } from '../folders/folders.service';

/**
 * A találati fájl a Fájlok oldalba épített keresőmezőnél (14. fejezet) —
 * a `folderId`-t a kliens arra használja, hogy kattintáskor a fájlt
 * tartalmazó mappába navigáljon, nem a globális `/search` oldalra.
 */
export interface SearchFileDto extends FileSummaryDto {
  folderId: string;
}

export interface SearchResults {
  folders: FolderSummary[];
  files: SearchFileDto[];
  page: number;
  pageSize: number;
  totalFolders: number;
  totalFiles: number;
}

/**
 * Fájlnév szerinti keresés (FR-15, 14. fejezet).
 *
 * A találatok a Fájlok oldal fejlécébe épített keresőmezőből (nem külön
 * menüpontból/oldalról) érkező lekérdezést szolgálják ki — a hatókör
 * (saját + közvetlenül megosztott elemek) és a végpont változatlan maradt.
 *
 * Hatókör-korlátozás, dokumentált egyszerűsítés: a keresés a felhasználó saját
 * fájljaira/mappáira, valamint a *közvetlenül* megosztott elemekre terjed ki —
 * egy megosztott mappa mélyebb tartalmában névre kereséssel egyelőre nem
 * lehet találni, mert az egy tetszőlegesen mély, minden megosztott mappafára
 * kiterjedő bejárást igényelne minden egyes kereséskor. Ehhez a mappát meg
 * kell nyitni (ahol a hozzáférés az öröklődő jogosultság miatt, 12.1
 * alfejezet, már működik).
 */
@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(
    userId: string,
    query: string,
    pagination: PaginationQueryDto,
  ): Promise<SearchResults> {
    const [sharedFolders, sharedFiles] = await Promise.all([
      this.prisma.permission.findMany({
        where: { userId, resourceType: 'FOLDER' },
        select: { resourceId: true },
      }),
      this.prisma.permission.findMany({
        where: { userId, resourceType: 'FILE' },
        select: { resourceId: true },
      }),
    ]);

    const folderWhere = {
      deletedAt: null,
      name: { contains: query, mode: 'insensitive' as const },
      OR: [
        { ownerId: userId },
        {
          id: { in: sharedFolders.map((permission) => permission.resourceId) },
        },
      ],
    };
    const fileWhere = {
      deletedAt: null,
      name: { contains: query, mode: 'insensitive' as const },
      OR: [
        { ownerId: userId },
        { id: { in: sharedFiles.map((permission) => permission.resourceId) } },
      ],
    };

    const skip = (pagination.page - 1) * pagination.pageSize;
    const [folders, totalFolders, files, totalFiles] = await Promise.all([
      this.prisma.folder.findMany({
        where: folderWhere,
        orderBy: { name: 'asc' },
        skip,
        take: pagination.pageSize,
      }),
      this.prisma.folder.count({ where: folderWhere }),
      this.prisma.file.findMany({
        where: fileWhere,
        orderBy: { name: 'asc' },
        skip,
        take: pagination.pageSize,
        select: {
          id: true,
          name: true,
          mimeType: true,
          sizeBytes: true,
          thumbnailKey: true,
          ownerId: true,
          createdAt: true,
          folderId: true,
        },
      }),
      this.prisma.file.count({ where: fileWhere }),
    ]);

    return {
      folders,
      files: files.map((file) => ({
        ...serializeFileSummary(file),
        folderId: file.folderId,
      })),
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalFolders,
      totalFiles,
    };
  }
}
