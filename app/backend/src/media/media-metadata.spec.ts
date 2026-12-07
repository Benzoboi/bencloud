import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import {
  displayDimensions,
  parseFrameRate,
  probeMediaMetadata,
  toNaiveDateTime,
} from './media-metadata';

/**
 * A fájlinformációs panel technikai adatainak kiolvasása (11.3 alfejezet). A
 * képes tesztek valódi, a `sharp`-pal futásidőben előállított JPEG/PNG fájlokon
 * futnak, EXIF-adatokkal együtt — így a teljes olvasási lánc (sharp → nyers
 * EXIF-blokk → exif-reader → leképezés) ellenőrzésre kerül, nem csak egy mock.
 */
describe('parseFrameRate', () => {
  it('a tört alakú NTSC képkocka-sebességet két tizedesre kerekíti', () => {
    expect(parseFrameRate('30000/1001')).toBe(29.97);
  });

  it('az egész értékű törtet számmá alakítja', () => {
    expect(parseFrameRate('25/1')).toBe(25);
  });

  it('a nevező nélküli értéket is elfogadja', () => {
    expect(parseFrameRate('24')).toBe(24);
  });

  it('a 0/0 (ismeretlen) értékre null-t ad', () => {
    expect(parseFrameRate('0/0')).toBeNull();
  });

  it('hiányzó értékre null-t ad', () => {
    expect(parseFrameRate(undefined)).toBeNull();
  });
});

describe('toNaiveDateTime', () => {
  it('a falióra-időt időzóna-eltolás nélkül, Z utótag nélkül adja vissza', () => {
    expect(toNaiveDateTime(new Date(Date.UTC(2024, 6, 15, 14, 32, 10)))).toBe(
      '2024-07-15T14:32:10',
    );
  });

  it('érvénytelen dátumra null-t ad', () => {
    expect(toNaiveDateTime(new Date('nem dátum'))).toBeNull();
  });

  it('nem Date típusú értékre null-t ad', () => {
    expect(toNaiveDateTime('2024:07:15 14:32:10')).toBeNull();
  });
});

describe('displayDimensions', () => {
  it('90°-os elforgatást jelölő orientációnál felcseréli a méreteket', () => {
    expect(displayDimensions(4032, 3024, 6)).toEqual({
      width: 3024,
      height: 4032,
    });
  });

  it('normál orientációnál nem változtat', () => {
    expect(displayDimensions(4032, 3024, 1)).toEqual({
      width: 4032,
      height: 3024,
    });
  });

  it('hiányzó orientációnál nem változtat', () => {
    expect(displayDimensions(800, 600, null)).toEqual({
      width: 800,
      height: 600,
    });
  });
});

describe('probeMediaMetadata', () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'media-metadata-'));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('kiolvassa a kép felbontását és EXIF-adatait', async () => {
    const path = join(dir, 'foto.jpg');
    await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#336699' },
    })
      .jpeg()
      .withExif({
        IFD0: { Make: 'Canon', Model: 'EOS R6' },
        IFD2: { DateTimeOriginal: '2024:07:15 14:32:10' },
      })
      .toFile(path);

    await expect(probeMediaMetadata(path, 'image')).resolves.toEqual({
      media: {
        width: 64,
        height: 48,
        durationSeconds: null,
        videoCodec: null,
        audioCodec: null,
        frameRate: null,
        bitRate: null,
        audioTrackCount: null,
      },
      photo: {
        takenAt: '2024-07-15T14:32:10',
        cameraMake: 'Canon',
        cameraModel: 'EOS R6',
      },
    });
  });

  it('álló tájolású (EXIF 6) fotónál a megjelenített felbontást adja', async () => {
    const path = join(dir, 'allo.jpg');
    await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#000000' },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(path);

    const result = await probeMediaMetadata(path, 'image');

    expect(result.media).toMatchObject({ width: 48, height: 64 });
  });

  it('EXIF nélküli képnél a fényképezési adat null, a felbontás megvan', async () => {
    const path = join(dir, 'kepernyokep.png');
    await sharp({
      create: { width: 10, height: 20, channels: 4, background: '#ffffff' },
    })
      .png()
      .toFile(path);

    const result = await probeMediaMetadata(path, 'image');

    expect(result.photo).toBeNull();
    expect(result.media).toMatchObject({ width: 10, height: 20 });
  });

  it('sérült képfájlnál nem dob kivételt, csak üres eredményt ad', async () => {
    const path = join(dir, 'serult.jpg');
    await writeFile(path, Buffer.from('ez nem egy kép'));

    await expect(probeMediaMetadata(path, 'image')).resolves.toEqual({
      media: null,
      photo: null,
    });
  });

  it('nem médiafájlnál meg sem kísérli a fájl olvasását', async () => {
    await expect(
      probeMediaMetadata(join(dir, 'nem-letezik.pdf'), 'document'),
    ).resolves.toEqual({ media: null, photo: null });
  });
});
