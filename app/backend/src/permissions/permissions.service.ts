import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccessLevel, ResourceType } from '../../generated/prisma/enums';
import {
  serializeFileSummary,
  type FileSummaryDto,
} from '../common/serialize-file';

export interface PermissionGrantDto {
  userId: string;
  username: string;
  accessLevel: AccessLevel;
}

export interface SharedFolderDto {
  id: string;
  name: string;
  color: string | null;
  ownerUsername: string;
  accessLevel: AccessLevel;
  createdAt: Date;
}

export interface SharedFileDto extends FileSummaryDto {
  ownerUsername: string;
  accessLevel: AccessLevel;
}

/**
 * Jogosultság-kezelés és megosztás (7. fejezet, kiegészítve a 12. fejezetben).
 *
 * A szolgáltatás két réteget fog össze. Az alsó réteg (`hasAccess`,
 * `hasInheritedAccess`) az erőforrás-hozzáférés eldöntéséért felel, és ezt
 * kizárólag a `hasFolderAccess`/`hasFileAccess` metódusokon keresztül teszi
 * elérhetővé — ezek egyszerre ellenőrzik a közvetlen (az adott fájlra/mappára
 * szóló) és az örökölt (egy felmenő mappa megosztásából származó)
 * jogosultságot, így ezt a döntést egyetlen helyen kell helyesen megoldani.
 * Ezt használja mind a `ResourceAccessGuard` (URL-paraméterből érkező
 * erőforrás-azonosítóknál), mind a `FilesService`/`FoldersService` azon pontjai,
 * ahol a cél-erőforrás a kérés törzséből érkezik (áthelyezés, másolás,
 * mappa-létrehozás) — a guard deklaratív `@RequireAccess`-e ezeket nem tudja
 * lefedni, mert nem az URL-ben, hanem a body-ban van az azonosító.
 *
 * A felső réteg (`grant`/`revoke`/`listGrants`/`listSharedWithMe`) a
 * megosztás kezelőfelületét szolgálja ki (FR-5, 12.2 alfejezet) — ezekhez
 * mindig a tulajdonos jogosultsága szükséges, függetlenül attól, hogy valaki
 * más EDIT jogosultsággal rendelkezik-e az erőforráshoz.
 */
@Injectable()
export class PermissionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Eldönti, hogy `userId` rendelkezik-e legalább `required` szintű jogosultsággal
   * a megadott erőforráshoz — kizárólag a közvetlenül arra az erőforrásra szóló
   * `Permission`-bejegyzés alapján, öröklés nélkül. A tulajdonos (ownerId === userId)
   * mindig teljes (EDIT) jogosultsággal rendelkezik saját erőforrásához.
   */
  private async hasAccess(params: {
    userId: string;
    ownerId: string;
    resourceType: ResourceType;
    resourceId: string;
    required: AccessLevel;
  }): Promise<boolean> {
    const { userId, ownerId, resourceType, resourceId, required } = params;
    if (ownerId === userId) {
      return true;
    }
    const permission = await this.prisma.permission.findUnique({
      where: {
        resourceType_resourceId_userId: { resourceType, resourceId, userId },
      },
    });
    if (!permission) {
      return false;
    }
    return required === 'VIEW' || permission.accessLevel === 'EDIT';
  }

  /**
   * Eldönti, van-e `userId`-nek `required` szintű jogosultsága a `startFolderId`
   * mappához vagy bármely felmenőjéhez — egyetlen, felfelé haladó rekurzív
   * CTE-vel. Ez teszi lehetővé, hogy egy megosztott mappa EDIT jogosultsága a
   * benne lévő fájlokra és almappákra is kiterjedjen, explicit, soronkénti
   * megosztás nélkül — így egy egész könyvtárfát elég egyszer megosztani.
   */
  private async hasInheritedAccess(
    userId: string,
    startFolderId: string,
    required: AccessLevel,
  ): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<
      Array<{ accessLevel: AccessLevel }>
    >`
      WITH RECURSIVE ancestors AS (
        SELECT id, "parentId" FROM "Folder" WHERE id = ${startFolderId}
        UNION ALL
        SELECT f.id, f."parentId" FROM "Folder" f INNER JOIN ancestors a ON f.id = a."parentId"
      )
      SELECT p."accessLevel" AS "accessLevel" FROM "Permission" p
      WHERE p."userId" = ${userId}
        AND p."resourceType" = 'FOLDER'
        AND p."resourceId" IN (SELECT id FROM ancestors)
    `;
    if (rows.length === 0) {
      return false;
    }
    return (
      required === 'VIEW' || rows.some((row) => row.accessLevel === 'EDIT')
    );
  }

  /** Egy mappához van-e (közvetlen vagy örökölt) `required` szintű jogosultság. */
  async hasFolderAccess(
    userId: string,
    folderId: string,
    required: AccessLevel,
  ): Promise<boolean> {
    const folder = await this.prisma.folder.findUnique({
      where: { id: folderId },
      select: { ownerId: true, parentId: true },
    });
    if (!folder) {
      throw new NotFoundException('A mappa nem található.');
    }
    if (folder.ownerId === userId) {
      return true;
    }
    const direct = await this.hasAccess({
      userId,
      ownerId: folder.ownerId,
      resourceType: 'FOLDER',
      resourceId: folderId,
      required,
    });
    if (direct) {
      return true;
    }
    return folder.parentId
      ? this.hasInheritedAccess(userId, folder.parentId, required)
      : false;
  }

  /** Egy fájlhoz van-e (közvetlen, vagy a tartalmazó mappán keresztül örökölt) `required` szintű jogosultság. */
  async hasFileAccess(
    userId: string,
    fileId: string,
    required: AccessLevel,
  ): Promise<boolean> {
    const file = await this.prisma.file.findUnique({
      where: { id: fileId },
      select: { ownerId: true, folderId: true },
    });
    if (!file) {
      throw new NotFoundException('A fájl nem található.');
    }
    if (file.ownerId === userId) {
      return true;
    }
    const direct = await this.hasAccess({
      userId,
      ownerId: file.ownerId,
      resourceType: 'FILE',
      resourceId: fileId,
      required,
    });
    return direct || this.hasInheritedAccess(userId, file.folderId, required);
  }

  /** A megosztás kezelőfelülete csak a tulajdonosnak elérhető, EDIT jogosultsággal rendelkező társ-szerkesztőnek nem. */
  private async assertOwner(
    callerId: string,
    resourceType: ResourceType,
    resourceId: string,
  ): Promise<string> {
    const ownerId =
      resourceType === 'FOLDER'
        ? (
            await this.prisma.folder.findUnique({
              where: { id: resourceId },
              select: { ownerId: true },
            })
          )?.ownerId
        : (
            await this.prisma.file.findUnique({
              where: { id: resourceId },
              select: { ownerId: true },
            })
          )?.ownerId;
    if (!ownerId) {
      throw new NotFoundException(
        resourceType === 'FOLDER'
          ? 'A mappa nem található.'
          : 'A fájl nem található.',
      );
    }
    if (ownerId !== callerId) {
      throw new ForbiddenException(
        'Csak a tulajdonos kezelheti az erőforrás megosztásait.',
      );
    }
    return ownerId;
  }

  async listGrants(
    callerId: string,
    resourceType: ResourceType,
    resourceId: string,
  ): Promise<PermissionGrantDto[]> {
    await this.assertOwner(callerId, resourceType, resourceId);
    const rows = await this.prisma.permission.findMany({
      where: { resourceType, resourceId },
      include: { user: { select: { id: true, username: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      userId: row.user.id,
      username: row.user.username,
      accessLevel: row.accessLevel,
    }));
  }

  /**
   * Megosztás felhasználónév vagy e-mail cím alapján (FR-5). A célfelhasználó
   * azonosítására szándékosan nem az `id`-t kérjük a klienstől — a
   * megosztás-párbeszéd egy emberi olvasatú azonosítót kap be, ahogy a
   * `GET /users/lookup` találatai is ezt adják vissza.
   */
  async grant(
    callerId: string,
    resourceType: ResourceType,
    resourceId: string,
    identifier: string,
    accessLevel: AccessLevel,
  ): Promise<PermissionGrantDto> {
    const ownerId = await this.assertOwner(callerId, resourceType, resourceId);
    const target = await this.prisma.user.findFirst({
      where: { OR: [{ username: identifier }, { email: identifier }] },
      select: { id: true, username: true },
    });
    if (!target) {
      throw new NotFoundException(
        'Nincs ilyen felhasználónevű vagy e-mail című regisztrált felhasználó.',
      );
    }
    if (target.id === ownerId) {
      throw new ConflictException(
        'A saját erőforrásodat nem oszthatod meg magaddal.',
      );
    }
    const permission = await this.prisma.permission.upsert({
      where: {
        resourceType_resourceId_userId: {
          resourceType,
          resourceId,
          userId: target.id,
        },
      },
      create: { resourceType, resourceId, userId: target.id, accessLevel },
      update: { accessLevel },
    });
    return {
      userId: target.id,
      username: target.username,
      accessLevel: permission.accessLevel,
    };
  }

  async revoke(
    callerId: string,
    resourceType: ResourceType,
    resourceId: string,
    targetUserId: string,
  ): Promise<void> {
    await this.assertOwner(callerId, resourceType, resourceId);
    await this.prisma.permission.deleteMany({
      where: { resourceType, resourceId, userId: targetUserId },
    });
  }

  /**
   * A "Megosztva velem" nézet (12.2 alfejezet) adatai: kizárólag a `userId`-nek
   * *közvetlenül* megosztott mappák és fájlok — egy megosztott mappán belüli,
   * örökölt hozzáférésű almappa/fájl itt nem jelenik meg külön sorként, csak a
   * mappa megnyitása után, ugyanúgy, ahogy egy hagyományos fájlböngészőben.
   * A törölt (lomtárban lévő) elemek nem szerepelnek.
   */
  async listSharedWithMe(
    userId: string,
  ): Promise<{ folders: SharedFolderDto[]; files: SharedFileDto[] }> {
    const [folderGrants, fileGrants] = await Promise.all([
      this.prisma.permission.findMany({
        where: { userId, resourceType: 'FOLDER' },
        select: { resourceId: true, accessLevel: true },
      }),
      this.prisma.permission.findMany({
        where: { userId, resourceType: 'FILE' },
        select: { resourceId: true, accessLevel: true },
      }),
    ]);
    const accessByFolder = new Map(
      folderGrants.map((g) => [g.resourceId, g.accessLevel]),
    );
    const accessByFile = new Map(
      fileGrants.map((g) => [g.resourceId, g.accessLevel]),
    );

    // Nem rövidítjük le a lekérdezést üres jogosultsághalmaznál: a Prisma az
    // `in: []` feltételre önmagában is helyesen üres tömböt ad, egy elágazó
    // ternáris viszont (egy `[]` ág és egy `findMany` promise-ág) összezavarná
    // a `Promise.all` típuskövetkeztetését.
    const [folders, files] = await Promise.all([
      this.prisma.folder.findMany({
        where: { id: { in: [...accessByFolder.keys()] }, deletedAt: null },
        select: {
          id: true,
          name: true,
          color: true,
          createdAt: true,
          owner: { select: { username: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.file.findMany({
        where: { id: { in: [...accessByFile.keys()] }, deletedAt: null },
        select: {
          id: true,
          name: true,
          mimeType: true,
          sizeBytes: true,
          thumbnailKey: true,
          ownerId: true,
          createdAt: true,
          owner: { select: { username: true } },
        },
        orderBy: { name: 'asc' },
      }),
    ]);

    return {
      folders: folders.map((folder) => ({
        id: folder.id,
        name: folder.name,
        color: folder.color,
        ownerUsername: folder.owner.username,
        // A `findMany` a lekérdezéskor gyűjtött Map-ből biztosan megtalálja a szintet,
        // hiszen a mappa azonosítója pontosan az onnan vett kulcshalmazból származik.
        accessLevel: accessByFolder.get(folder.id)!,
        createdAt: folder.createdAt,
      })),
      files: files.map((file) => ({
        ...serializeFileSummary(file),
        ownerUsername: file.owner.username,
        accessLevel: accessByFile.get(file.id)!,
      })),
    };
  }
}
