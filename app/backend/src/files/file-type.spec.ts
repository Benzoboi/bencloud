import { describeFileType, fileExtension } from './file-type';

/**
 * A fájlinformációs panel típusleírása (11.3 alfejezet) tiszta, determinisztikus
 * logika, ezért teljes egészében unit tesztekkel ellenőrizhető (NFR-8). A
 * tesztek külön kitérnek a böngészők által küldött megbízhatatlan MIME-típusokra.
 */
describe('fileExtension', () => {
  it('a kiterjesztést kisbetűsen, pont nélkül adja vissza', () => {
    expect(fileExtension('IMG_4726.JPG')).toBe('jpg');
  });

  it('több pont esetén az utolsó utáni részt veszi', () => {
    expect(fileExtension('mentes.tar.gz')).toBe('gz');
  });

  it('kiterjesztés nélküli névre null-t ad', () => {
    expect(fileExtension('README')).toBeNull();
  });

  it('rejtett fájlnál (ponttal kezdődő név) nincs kiterjesztés', () => {
    expect(fileExtension('.bashrc')).toBeNull();
  });

  it('a mondatközi pontot nem tekinti kiterjesztésnek', () => {
    expect(fileExtension('Szerződés. Végleges változat')).toBeNull();
  });

  it('ponttal végződő névre null-t ad', () => {
    expect(fileExtension('jegyzet.')).toBeNull();
  });
});

describe('describeFileType', () => {
  it('képet a MIME-típus alapján sorol be', () => {
    expect(describeFileType('IMG_4726.JPG', 'image/jpeg')).toEqual({
      extension: 'jpg',
      kind: 'image',
      typeLabel: 'JPG-kép',
    });
  });

  it('octet-stream MIME esetén a kiterjesztésből ismeri fel a videót', () => {
    // A böngészők az .mkv fájlokhoz jellemzően nem küldenek video/* típust.
    expect(
      describeFileType('Film.2010.mkv', 'application/octet-stream'),
    ).toEqual({
      extension: 'mkv',
      kind: 'video',
      typeLabel: 'MKV-videó',
    });
  });

  it('a text/plain-ként érkező .srt fájlt feliratnak ismeri fel', () => {
    expect(describeFileType('film.hu.srt', 'text/plain').kind).toBe('subtitle');
  });

  it('a PDF-et dokumentumként írja le', () => {
    expect(
      describeFileType('szakdolgozat.pdf', 'application/pdf').typeLabel,
    ).toBe('PDF-dokumentum');
  });

  it('ismeretlen kiterjesztésnél általános fájlt ad, a kiterjesztéssel', () => {
    expect(describeFileType('adat.xyz', 'application/octet-stream')).toEqual({
      extension: 'xyz',
      kind: 'other',
      typeLabel: 'XYZ-fájl',
    });
  });

  it('kiterjesztés nélkül a típusnév nagybetűvel kezdődik', () => {
    expect(
      describeFileType('README', 'application/octet-stream').typeLabel,
    ).toBe('Fájl');
  });

  it('a prototípus-lánc neveit nem tekinti ismert kiterjesztésnek', () => {
    expect(
      describeFileType('furcsa.constructor', 'application/octet-stream').kind,
    ).toBe('other');
  });
});
