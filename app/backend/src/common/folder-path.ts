import type { PrismaService } from '../prisma/prisma.service';

export interface FolderPathSegment {
  id: string;
  name: string;
}

/**
 * Egy mappa és összes felmenőjének útvonala a gyökértől lefelé (11.3 alfejezet).
 *
 * Egyetlen rekurzív CTE-lekérdezés, szemben a naiv felfelé bejárással, amely
 * egy N mélységű mappánál N darab egymás utáni lekérdezést igényelne. A
 * rekurzió biztosan véget ér, mert a mappa-áthelyezés a körkörös hivatkozást
 * tiltja (`FoldersService.assertNotCyclic`, 8. fejezet).
 */
export async function loadFolderPath(
  prisma: PrismaService,
  folderId: string,
): Promise<FolderPathSegment[]> {
  return prisma.$queryRaw<FolderPathSegment[]>`
    WITH RECURSIVE ancestors AS (
      SELECT id, name, "parentId", 0 AS depth FROM "Folder" WHERE id = ${folderId}
      UNION ALL
      SELECT f.id, f.name, f."parentId", a.depth + 1
      FROM "Folder" f INNER JOIN ancestors a ON f.id = a."parentId"
    )
    SELECT id, name FROM ancestors ORDER BY depth DESC
  `;
}
