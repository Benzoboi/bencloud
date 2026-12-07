import { buildCopyName } from './copy-name';

/**
 * A másolatnév-képzés (12.5 alfejezet) tiszta függvény, ezért unit teszttel
 * teljes egészében ellenőrizhető (NFR-8).
 */
describe('buildCopyName', () => {
  it('kiterjesztéssel rendelkező fájlnál a kiterjesztés előtt szúrja be a jelölést', () => {
    expect(buildCopyName('nyaralas.jpg')).toBe('nyaralas (másolat).jpg');
  });

  it('kiterjesztés nélküli névnél a jelölést a név végére teszi', () => {
    expect(buildCopyName('README')).toBe('README (másolat)');
  });

  it('egy már másolt fájl ismételt másolásakor sorszámoz', () => {
    expect(buildCopyName('nyaralas (másolat).jpg')).toBe(
      'nyaralas (másolat 2).jpg',
    );
  });

  it('a sorszámozott másolatot tovább növeli', () => {
    expect(buildCopyName('nyaralas (másolat 2).jpg')).toBe(
      'nyaralas (másolat 3).jpg',
    );
    expect(buildCopyName('nyaralas (másolat 9).jpg')).toBe(
      'nyaralas (másolat 10).jpg',
    );
  });

  it('rejtett (ponttal kezdődő) fájlnevet egészében alapnévnek tekinti', () => {
    expect(buildCopyName('.bashrc')).toBe('.bashrc (másolat)');
  });

  it('több pontot tartalmazó névnél csak az utolsó kiterjesztést választja le', () => {
    expect(buildCopyName('mentes.tar.gz')).toBe('mentes.tar (másolat).gz');
  });

  it('a "(másolat)" szöveget tartalmazó, de nem a végén álló névbe nem nyúl bele mintaként', () => {
    expect(buildCopyName('rólam (másolat) szóló jegyzet.txt')).toBe(
      'rólam (másolat) szóló jegyzet (másolat).txt',
    );
  });
});
