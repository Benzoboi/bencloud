import { ServiceUnavailableException } from '@nestjs/common';
import { OmdbClient } from './omdb.client';

/**
 * Az OMDb-kliens a rendszer egyetlen külső függősége, ezért a tesztek a
 * hálózatot nem érik el: a globális `fetch` helyettesítésével azt ellenőrzik,
 * hogy a kliens (1) helyesen állítja-e össze a kéréseket, (2) helyesen
 * képezi-e le az OMDb sajátos válaszformátumát (pl. a hiányzó mezőket jelölő
 * "N/A" karakterláncot), és (3) helyesen különbözteti-e meg a "nincs találat"
 * és a "szolgáltatás nem használható" eseteket (10.3 alfejezet, NFR-8).
 */
describe('OmdbClient', () => {
  let fetchMock: jest.SpyInstance<Promise<Response>, Parameters<typeof fetch>>;

  function respondWith(body: unknown, status = 200): void {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  }

  function requestedUrl(callIndex = 0): URL {
    const input = fetchMock.mock.calls[callIndex][0];
    return new URL(input instanceof Request ? input.url : input);
  }

  beforeEach(() => {
    process.env.OMDB_API_KEY = 'teszt-kulcs';
    process.env.OMDB_BASE_URL = 'http://omdb.teszt/';
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    delete process.env.OMDB_API_KEY;
    delete process.env.OMDB_BASE_URL;
  });

  it('kulcs nélkül nincs beállítva, és hálózati kérést sem indít', async () => {
    delete process.env.OMDB_API_KEY;
    const client = new OmdbClient();

    expect(client.isConfigured()).toBe(false);
    await expect(
      client.findByTitle('The Matrix', '1999', 'movie'),
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a cím szerinti keresés a megfelelő paraméterekkel hívja a szolgáltatást', async () => {
    respondWith({ Response: 'False', Error: 'Movie not found!' });
    const client = new OmdbClient();

    await client.findByTitle('The Matrix', '1999', 'movie');

    const url = requestedUrl();
    expect(url.origin).toBe('http://omdb.teszt');
    expect(url.searchParams.get('apikey')).toBe('teszt-kulcs');
    expect(url.searchParams.get('t')).toBe('The Matrix');
    expect(url.searchParams.get('y')).toBe('1999');
    expect(url.searchParams.get('type')).toBe('movie');
    expect(url.searchParams.get('plot')).toBe('full');
  });

  it('a választ leképezi, az "N/A" mezőket null-ra, a műfajokat listára bontva', async () => {
    respondWith({
      Response: 'True',
      imdbID: 'tt0133093',
      Title: 'The Matrix',
      Year: '1999',
      Plot: 'A hacker learns the truth.',
      Genre: 'Action, Sci-Fi',
      Director: 'Lana Wachowski, Lilly Wachowski',
      Actors: 'N/A',
      Runtime: '136 min',
      imdbRating: '8.7',
      Poster: 'N/A',
    });
    const client = new OmdbClient();

    await expect(
      client.findByTitle('The Matrix', '1999', 'movie'),
    ).resolves.toEqual({
      imdbId: 'tt0133093',
      title: 'The Matrix',
      year: '1999',
      plot: 'A hacker learns the truth.',
      genres: ['Action', 'Sci-Fi'],
      director: 'Lana Wachowski, Lilly Wachowski',
      actors: null,
      runtime: '136 min',
      imdbRating: 8.7,
      posterUrl: null,
    });
  });

  it('a "nincs találat" választ null-ként adja vissza, nem kivételként', async () => {
    respondWith({ Response: 'False', Error: 'Movie not found!' });
    const client = new OmdbClient();

    await expect(
      client.findByTitle('Nemletezo Film', null, 'movie'),
    ).resolves.toBeNull();
  });

  it('a napi kvóta kimerülését kivételként jelzi, hogy a szkennelés megálljon', async () => {
    // Ha ez null lenne, a szkennelés minden hátralévő fájlt tévesen
    // "nem található" állapotba tenne.
    respondWith({ Response: 'False', Error: 'Request limit reached!' });
    const client = new OmdbClient();

    await expect(
      client.findByTitle('The Matrix', null, 'movie'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('az érvénytelen kulcsot (HTTP 401) kivételként jelzi', async () => {
    respondWith({ Response: 'False', Error: 'Invalid API key!' }, 401);
    const client = new OmdbClient();

    await expect(
      client.findByTitle('The Matrix', null, 'movie'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('az évad-lekérdezés egyetlen kérésből adja vissza az epizódlistát', async () => {
    respondWith({
      Response: 'True',
      Title: 'Breaking Bad',
      Season: '1',
      Episodes: [
        {
          Title: 'Pilot',
          Released: '2008-01-20',
          Episode: '1',
          imdbRating: '9.0',
        },
        {
          Title: "Cat's in the Bag...",
          Released: '2008-01-27',
          Episode: '2',
          imdbRating: 'N/A',
        },
        { Title: 'Hibás bejegyzés', Episode: 'N/A' },
      ],
    });
    const client = new OmdbClient();

    const episodes = await client.getSeason('tt0903747', 1);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestedUrl().searchParams.get('Season')).toBe('1');
    expect(episodes).toEqual([
      { episode: 1, title: 'Pilot', released: '2008-01-20', imdbRating: 9 },
      {
        episode: 2,
        title: "Cat's in the Bag...",
        released: '2008-01-27',
        imdbRating: null,
      },
    ]);
  });

  it('a keresési találatok közül kihagyja az azonosító nélkülieket', async () => {
    respondWith({
      Response: 'True',
      Search: [
        { imdbID: 'tt0100507', Title: 'Rocky V', Year: '1990', Poster: 'N/A' },
        { Title: 'Azonosító nélkül', Year: '1990' },
      ],
    });
    const client = new OmdbClient();

    await expect(client.search('Rocky 5', 'movie')).resolves.toEqual([
      {
        imdbId: 'tt0100507',
        title: 'Rocky V',
        year: '1990',
        kind: 'movie',
        posterUrl: null,
      },
    ]);
  });

  it('sikertelen borító-letöltésnél null-t ad, hogy a találat ne vesszen el', async () => {
    fetchMock.mockResolvedValue(new Response('nincs ilyen', { status: 404 }));
    const client = new OmdbClient();

    await expect(
      client.downloadPoster('http://omdb.teszt/poster.jpg'),
    ).resolves.toBeNull();
  });
});
