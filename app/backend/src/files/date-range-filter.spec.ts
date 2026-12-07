import { takenAtRangeFilter } from './date-range-filter';

describe('takenAtRangeFilter', () => {
  it('üres szűrőt ad, ha sem `takenFrom`, sem `takenTo` nincs megadva', () => {
    expect(takenAtRangeFilter(undefined, undefined)).toEqual({});
  });

  it('csak alsó határral a nap elejétől szűr', () => {
    const filter = takenAtRangeFilter('2024-07-01', undefined);
    expect(filter).toEqual({
      OR: [
        { takenAt: { gte: new Date('2024-07-01') } },
        {
          AND: [
            { takenAt: null },
            { createdAt: { gte: new Date('2024-07-01') } },
          ],
        },
      ],
    });
  });

  it('csak felső határral a nap végéig (23:59:59.999) szűr', () => {
    const filter = takenAtRangeFilter(undefined, '2024-07-31');
    expect(filter).toEqual({
      OR: [
        { takenAt: { lte: new Date('2024-07-31T23:59:59.999') } },
        {
          AND: [
            { takenAt: null },
            { createdAt: { lte: new Date('2024-07-31T23:59:59.999') } },
          ],
        },
      ],
    });
  });

  it('mindkét határral zárt intervallumot ad', () => {
    const filter = takenAtRangeFilter('2024-07-01', '2024-07-31');
    expect(filter).toEqual({
      OR: [
        {
          takenAt: {
            gte: new Date('2024-07-01'),
            lte: new Date('2024-07-31T23:59:59.999'),
          },
        },
        {
          AND: [
            { takenAt: null },
            {
              createdAt: {
                gte: new Date('2024-07-01'),
                lte: new Date('2024-07-31T23:59:59.999'),
              },
            },
          ],
        },
      ],
    });
  });

  it('a `takenAt: null` ág biztosítja, hogy az EXIF nélküli fájlok a feltöltési dátumra essenek vissza', () => {
    const filter = takenAtRangeFilter('2024-01-01', undefined);
    if ('OR' in filter) {
      expect(filter.OR[1]).toEqual({
        AND: [
          { takenAt: null },
          { createdAt: { gte: new Date('2024-01-01') } },
        ],
      });
    } else {
      throw new Error('Az OR ág hiányzik.');
    }
  });
});
