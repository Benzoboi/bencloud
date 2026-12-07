/**
 * A mappaszínek rögzített palettája (12.6 alfejezet) — ugyanazok az értékek, mint a
 * Prisma `FolderColor` enum tagjai. Azért nem a generált enumot importáljuk
 * közvetlenül a `class-validator` `@IsIn`-hez, mert az futásidejű objektum, nem
 * `readonly` tömb; ez a lista a validáció és a frontend színkód-táblázata (12.6
 * alfejezet) közötti egyetlen forrás.
 */
export const FOLDER_COLORS = [
  'BLUE',
  'GREEN',
  'RED',
  'YELLOW',
  'PURPLE',
  'PINK',
  'ORANGE',
  'TEAL',
] as const;
