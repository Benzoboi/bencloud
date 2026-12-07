/**
 * A Galéria felvételi dátumtartomány-szűrője (14. fejezet, kontextuális
 * keresés). A `takenAt` csak EXIF-adattal rendelkező képeknél töltődik ki
 * (feltöltéskor, háttérben, ugyanúgy mint a miniatűrök) — ha `null`, a szűrés
 * a feltöltés idejére (`createdAt`) esik vissza, hogy egy EXIF nélküli fotó
 * ne tűnjön el nyomtalanul a dátumszűrés alól.
 *
 * Tisztán logikai, adatbázistól független darab — a `TakenAtRangeFilter`
 * kimenete közvetlenül Prisma `where`-be illeszthető, de maga a függvény
 * bemenet→kimenet leképezés, ezért unit tesztelhető (ugyanaz a döntés, mint a
 * másolat-elnevezésnél, 12.8 alfejezet).
 */

export interface DateRange {
  gte?: Date;
  lte?: Date;
}

export interface TakenAtRangeFilter {
  OR: [
    { takenAt: DateRange },
    { AND: [{ takenAt: null }, { createdAt: DateRange }] },
  ];
}

export function takenAtRangeFilter(
  takenFrom: string | undefined,
  takenTo: string | undefined,
): TakenAtRangeFilter | Record<string, never> {
  if (!takenFrom && !takenTo) {
    return {};
  }
  const gte = takenFrom ? new Date(takenFrom) : undefined;
  const lte = takenTo ? new Date(`${takenTo}T23:59:59.999`) : undefined;
  const range: DateRange = { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) };
  return {
    OR: [
      { takenAt: range },
      { AND: [{ takenAt: null }, { createdAt: range }] },
    ],
  };
}
