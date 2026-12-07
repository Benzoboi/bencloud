import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * OMDb API kliens (10.3 alfejezet).
 *
 * Adatvédelmi megfontolás (NFR-2): a szolgáltatás felé **kizárólag a fájlnévből
 * kinyert cím és évszám** kerül ki — soha nem a fájl, nem a teljes fájllista és
 * nem felhasználói azonosító. A borítókat egyszer letöltjük és helyben tároljuk,
 * így a könyvtár későbbi böngészése egyetlen külső kérést sem generál, és a
 * szolgáltató nem látja, ki mit és mikor néz.
 *
 * A funkció opcionális: `OMDB_API_KEY` hiányában a kliens `isConfigured() ===
 * false` állapotban marad, minden lekérdezés `null`-t ad, és a szkennelés a
 * fájlnévből kinyert adatokkal, `UNMATCHED` státusszal indexeli a fájlokat.
 * Ezzel az NFR-2 kikötése ("nincs *kötelező* külső függőség") teljesül.
 */

const DEFAULT_OMDB_BASE_URL = 'https://www.omdbapi.com/';
const REQUEST_TIMEOUT_MS = 10_000;

/** A kiadási év szöveges mező: sorozatnál tartomány is lehet (pl. "2008–2013"). */
export interface OmdbTitleData {
  imdbId: string;
  title: string;
  year: string | null;
  plot: string | null;
  genres: string[];
  director: string | null;
  actors: string | null;
  runtime: string | null;
  imdbRating: number | null;
  posterUrl: string | null;
}

export interface OmdbSeasonEpisode {
  episode: number;
  title: string | null;
  released: string | null;
  imdbRating: number | null;
}

export interface OmdbSearchHit {
  imdbId: string;
  title: string;
  year: string | null;
  kind: 'movie' | 'series';
  posterUrl: string | null;
}

/** Az OMDb minden hiányzó mezőt a szó szerinti "N/A" karakterlánccal ad vissza. */
function optional(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed === 'N/A' ? null : trimmed;
}

function optionalNumber(value: unknown): number | null {
  const text = optional(value);
  if (text === null) {
    return null;
  }
  const parsed = Number.parseFloat(text);
  return Number.isNaN(parsed) ? null : parsed;
}

function splitGenres(value: unknown): string[] {
  const text = optional(value);
  return text === null
    ? []
    : text
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
}

interface OmdbRawResponse {
  Response?: string;
  Error?: string;
  [key: string]: unknown;
}

@Injectable()
export class OmdbClient {
  private readonly logger = new Logger(OmdbClient.name);
  private readonly apiKey: string | undefined =
    process.env.OMDB_API_KEY?.trim() || undefined;

  /**
   * Felülírható alapcím: éles használatban mindig az OMDb nyilvános végpontja, a
   * végponttól végpontig tartó teszteknél viszont egy helyi mock-szerver (10.8
   * alfejezet) — így az integráció a külső szolgáltatás és kvótája nélkül is
   * ellenőrizhető.
   */
  private readonly baseUrl: string =
    process.env.OMDB_BASE_URL?.trim() || DEFAULT_OMDB_BASE_URL;

  isConfigured(): boolean {
    return this.apiKey !== undefined;
  }

  /**
   * Cím (és opcionálisan évszám) alapú pontos keresés. Az OMDb `t=` paramétere
   * a "legjobb egyezést" adja vissza, ami a szkenneléshez megfelelő — a
   * bizonytalan esetek javítása a kézi újrapárosítás dolga (10.6 alfejezet).
   */
  async findByTitle(
    title: string,
    year: string | null,
    kind: 'movie' | 'series',
  ): Promise<OmdbTitleData | null> {
    const params: Record<string, string> = {
      t: title,
      type: kind,
      plot: 'full',
    };
    if (year) {
      params.y = year;
    }
    const data = await this.request(params);
    return data ? this.toTitleData(data) : null;
  }

  async findByImdbId(imdbId: string): Promise<OmdbTitleData | null> {
    const data = await this.request({ i: imdbId, plot: 'full' });
    return data ? this.toTitleData(data) : null;
  }

  /**
   * Egy teljes évad epizódlistája **egyetlen** kérésben.
   *
   * Ez a médiakönyvtár legfontosabb kvóta-optimalizációja (10.4 alfejezet): az
   * OMDb ingyenes kulcsa napi 1000 kérést enged, így egy 100 epizódos sorozat
   * epizódonkénti lekérdezése (101 kérés) önmagában elvinné a napi keret
   * tizedét. Évadonkénti lekérdezéssel ugyanez 1 + évadszám kérés.
   */
  async getSeason(
    imdbId: string,
    season: number,
  ): Promise<OmdbSeasonEpisode[]> {
    const data = await this.request({ i: imdbId, Season: String(season) });
    const rawEpisodes = data?.Episodes;
    if (!Array.isArray(rawEpisodes)) {
      return [];
    }
    return rawEpisodes
      .map((raw): OmdbSeasonEpisode | null => {
        const entry = raw as Record<string, unknown>;
        const episodeNumber = Number.parseInt(
          optional(entry.Episode) ?? '',
          10,
        );
        if (Number.isNaN(episodeNumber)) {
          return null;
        }
        return {
          episode: episodeNumber,
          title: optional(entry.Title),
          released: optional(entry.Released),
          imdbRating: optionalNumber(entry.imdbRating),
        };
      })
      .filter((entry): entry is OmdbSeasonEpisode => entry !== null);
  }

  /** Egyetlen epizód részletes adatai — csak igény szerint hívjuk (10.4 alfejezet). */
  async getEpisode(
    imdbId: string,
    season: number,
    episode: number,
  ): Promise<OmdbTitleData | null> {
    const data = await this.request({
      i: imdbId,
      Season: String(season),
      Episode: String(episode),
      plot: 'full',
    });
    return data ? this.toTitleData(data) : null;
  }

  /** Szabad szavas keresés a kézi újrapárosítás találati listájához (10.6 alfejezet). */
  async search(
    query: string,
    kind: 'movie' | 'series',
  ): Promise<OmdbSearchHit[]> {
    const data = await this.request({ s: query, type: kind });
    const rawResults = data?.Search;
    if (!Array.isArray(rawResults)) {
      return [];
    }
    return rawResults
      .map((raw): OmdbSearchHit | null => {
        const entry = raw as Record<string, unknown>;
        const imdbId = optional(entry.imdbID);
        const title = optional(entry.Title);
        if (!imdbId || !title) {
          return null;
        }
        return {
          imdbId,
          title,
          year: optional(entry.Year),
          kind,
          posterUrl: optional(entry.Poster),
        };
      })
      .filter((hit): hit is OmdbSearchHit => hit !== null);
  }

  /**
   * A borítót memóriába tölti, hogy a hívó a `StorageService`-en keresztül
   * lemezre írhassa. A pufferelés tudatos egyszerűsítés: a poszterek néhány
   * száz kilobájtos állományok, így a streamelés bonyolultsága (és a web-
   * stream → Node-stream konverzió) itt nem indokolt — szemben a
   * médiafájlokkal, ahol a streamelés kötelező (8. fejezet).
   */
  async downloadPoster(posterUrl: string): Promise<Buffer | null> {
    try {
      const response = await fetch(posterUrl, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        return null;
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (err: unknown) {
      this.logger.warn(`Borító letöltése sikertelen: ${describeError(err)}`);
      return null;
    }
  }

  private toTitleData(data: OmdbRawResponse): OmdbTitleData | null {
    const imdbId = optional(data.imdbID);
    const title = optional(data.Title);
    if (!imdbId || !title) {
      return null;
    }
    return {
      imdbId,
      title,
      year: optional(data.Year),
      plot: optional(data.Plot),
      genres: splitGenres(data.Genre),
      director: optional(data.Director),
      actors: optional(data.Actors),
      runtime: optional(data.Runtime),
      imdbRating: optionalNumber(data.imdbRating),
      posterUrl: optional(data.Poster),
    };
  }

  /**
   * Egyetlen belépési pont minden OMDb-hívásnak. A "nincs találat" és a
   * "szolgáltatás nem érhető el" eseteket tudatosan megkülönbözteti: előbbi
   * `null` (a fájl besorolatlan marad, a szkennelés folytatódik), utóbbi
   * kivétel — mert ha a napi kvóta elfogyott, a szkennelés folytatása minden
   * hátralévő fájlt tévesen "nem található" állapotba tenne.
   */
  private async request(
    params: Record<string, string>,
  ): Promise<OmdbRawResponse | null> {
    if (!this.apiKey) {
      return null;
    }

    const url = new URL(this.baseUrl);
    url.searchParams.set('apikey', this.apiKey);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err: unknown) {
      throw new ServiceUnavailableException(
        `Az OMDb szolgáltatás nem érhető el: ${describeError(err)}`,
      );
    }

    if (response.status === 401) {
      throw new ServiceUnavailableException(
        'Az OMDb API-kulcs érvénytelen vagy nincs aktiválva.',
      );
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        `Az OMDb szolgáltatás hibát adott (HTTP ${response.status}).`,
      );
    }

    const data = (await response.json()) as OmdbRawResponse;
    if (data.Response === 'True') {
      return data;
    }

    const error = data.Error ?? 'ismeretlen hiba';
    // A napi kvóta kimerülése nem "nincs találat", hanem a szkennelést
    // megszakító állapot — lásd a metódus dokumentációját.
    if (/limit reached/i.test(error)) {
      throw new ServiceUnavailableException(
        'Az OMDb napi kérés-limitje elfogyott. A szkennelés holnap folytatható.',
      );
    }
    return null;
  }
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
