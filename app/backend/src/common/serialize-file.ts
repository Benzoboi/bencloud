export interface FileSummaryDto {
  id: string;
  name: string;
  mimeType: string;
  /** String, nem number/bigint: a `BigInt` natívan nem szerializálható JSON-ná, a string forma pedig pontosságvesztés nélkül hordozza tetszőlegesen nagy fájlméret esetén is. */
  sizeBytes: string;
  thumbnailKey: string | null;
  createdAt: Date;
  /**
   * A tulajdonos azonosítója (12.2 alfejezet). Nem érzékeny adat — a frontend
   * ebből dönti el, hogy a bejelentkezett felhasználó a tulajdonos-e (pl. a
   * "Megosztás" menüpont csak neki jelenik meg), miután a megosztás miatt a
   * listázó végpontok immár nem csak a saját fájlokat adhatják vissza.
   */
  ownerId: string;
}

interface SerializableFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: bigint;
  thumbnailKey: string | null;
  createdAt: Date;
  ownerId: string;
}

export function serializeFileSummary(file: SerializableFile): FileSummaryDto {
  return {
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes.toString(),
    thumbnailKey: file.thumbnailKey,
    createdAt: file.createdAt,
    ownerId: file.ownerId,
  };
}
