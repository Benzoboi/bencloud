import { parseEpisodeName, parseMovieName } from './filename-parser';

/**
 * A fájlnév-felismerés az egyetlen olyan pontja a médiakönyvtárnak, amely
 * tisztán determinisztikus, külső szolgáltatástól független logika — ezért
 * automatizált tesztekkel teljes egészében lefedhető (NFR-8, 16. fejezet).
 * A teszteset-készlet a gyakorlatban előforduló elnevezési konvenciókat
 * követi, külön kitérve azokra a határesetekre, amelyek a naiv
 * megvalósításokat elrontják.
 */
describe('parseMovieName', () => {
  it('a pontokkal tagolt, kiadási jelölőkkel ellátott nevet címre és évszámra bontja', () => {
    expect(
      parseMovieName('The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv'),
    ).toEqual({
      title: 'The Matrix',
      year: '1999',
    });
  });

  it('a zárójelbe tett évszámot is felismeri', () => {
    expect(parseMovieName('Inception (2010).mp4')).toEqual({
      title: 'Inception',
      year: '2010',
    });
  });

  it('évszámot tartalmazó cím esetén az UTOLSÓ évszámot tekinti megjelenési évnek', () => {
    // A naiv "első illeszkedés" megközelítés itt 2049-et adna évszámnak,
    // és "Blade Runner" maradna címként.
    expect(parseMovieName('Blade Runner 2049 2017 2160p UHD.mkv')).toEqual({
      title: 'Blade Runner 2049',
      year: '2017',
    });
  });

  it('a csak évszámból álló címet nem nyeli el', () => {
    expect(parseMovieName('2012.2009.720p.mkv')).toEqual({
      title: '2012',
      year: '2009',
    });
  });

  it('a címben szereplő sorszámot nem tekinti kiadási jelölőnek', () => {
    // Regressziós teszt: amíg a puszta számok is a kiadási jelölők közt voltak,
    // ebből "Rocky" lett.
    expect(parseMovieName('Rocky 5 1080p.mkv')).toEqual({
      title: 'Rocky 5',
      year: null,
    });
  });

  it('a hangcsatorna-jelölést eltávolítja, az évszámot viszont megtartja', () => {
    expect(parseMovieName('Movie.Title.2015.DD5.1.x264.mkv')).toEqual({
      title: 'Movie Title',
      year: '2015',
    });
  });

  it('a szögletes zárójeles kiadói jelölést figyelmen kívül hagyja', () => {
    expect(parseMovieName('[YTS.MX] The Godfather 1972 1080p.mp4')).toEqual({
      title: 'The Godfather',
      year: '1972',
    });
  });

  it('évszám nélküli fájlnévnél is ad használható címet', () => {
    expect(parseMovieName('Interstellar.mkv')).toEqual({
      title: 'Interstellar',
      year: null,
    });
  });

  it('a felbontás-jelölést nem nézi évszámnak', () => {
    expect(parseMovieName('Arrival.2016.1920x1080.mkv')).toEqual({
      title: 'Arrival',
      year: '2016',
    });
  });
});

describe('parseEpisodeName', () => {
  it('felismeri az SxxExx formátumot', () => {
    expect(parseEpisodeName('Breaking.Bad.S01E02.1080p.mkv')).toEqual({
      seriesTitle: 'Breaking Bad',
      season: 1,
      episode: 2,
    });
  });

  it('felismeri az egyjegyű SxEx formátumot', () => {
    expect(parseEpisodeName('Sherlock.S2E1.mkv')).toEqual({
      seriesTitle: 'Sherlock',
      season: 2,
      episode: 1,
    });
  });

  it('felismeri a kötőjelekkel tagolt 3x07 formátumot', () => {
    expect(parseEpisodeName('The Office - 3x07 - Branch Closing.avi')).toEqual({
      seriesTitle: 'The Office',
      season: 3,
      episode: 7,
    });
  });

  it('felismeri a kiírt "Season 2 Episode 5" formátumot', () => {
    expect(parseEpisodeName('Show.Name.Season.2.Episode.5.mkv')).toEqual({
      seriesTitle: 'Show Name',
      season: 2,
      episode: 5,
    });
  });

  it('a sorozatcímből levágja az indulási évszámot', () => {
    expect(parseEpisodeName('Doctor.Who.2005.S01E01.mkv')).toEqual({
      seriesTitle: 'Doctor Who',
      season: 1,
      episode: 1,
    });
  });

  it('a felbontás-jelölést nem nézi epizód-jelölésnek', () => {
    // A `\b` határok nélkül az "1920x1080" a 12x34 mintára illeszkedne.
    expect(parseEpisodeName('Movie.Title.2019.1920x1080.mkv')).toBeNull();
  });

  it('epizód-jelölés nélküli (film) fájlnévre null-t ad', () => {
    expect(parseEpisodeName('The.Matrix.1999.1080p.mkv')).toBeNull();
  });
});
