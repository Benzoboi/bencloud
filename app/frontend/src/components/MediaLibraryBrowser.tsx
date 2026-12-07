"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import type {
  MediaKind,
  MediaLibrary,
  ScanProgress,
  TitleListPage,
  TitleSummary,
} from "@/lib/types";
import { LibrarySetupPanel } from "./LibrarySetupPanel";
import { TitleDetailModal } from "./TitleDetailModal";
import { FilmIcon, PlayIcon, SearchIcon, XIcon } from "./icons";

const PAGE_SIZE = 60;
const SCAN_POLL_MS = 1500;
/** Elnyeli a felhasználó gépelését, mielőtt a cím-szűrő kérést indítana (17. fejezet). */
const NAME_FILTER_DEBOUNCE_MS = 300;

interface MediaLibraryBrowserProps {
  kind: MediaKind;
  heading: string;
}

/**
 * A Filmek/Sorozatok oldal (10.7 alfejezet).
 *
 * A 9. fejezetben készült `MediaLibraryGrid`-től abban tér el, hogy nem a
 * felhasználó *összes* videóját listázza, hanem egy kijelölt könyvtár indexelt
 * *műveit* — valódi borítókkal, adatlappal, sorozatoknál évad/epizód
 * bontásban. A mindig sötét, mozi-szerű megjelenést (9.15 alfejezet) megtartja.
 */
export function MediaLibraryBrowser({ kind, heading }: MediaLibraryBrowserProps) {
  const [libraries, setLibraries] = useState<MediaLibrary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [titles, setTitles] = useState<TitleSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [metadataAvailable, setMetadataAvailable] = useState(false);
  const [scan, setScan] = useState<ScanProgress | null>(null);
  const [managing, setManaging] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openTitleId, setOpenTitleId] = useState<string | null>(null);

  // Kontextuális keresés (17. fejezet): cím-töredék és pontos műfaj-szűrő a
  // Filmek/Sorozatok fejlécébe építve, a szkennelt OMDb-metaadatból (10. fejezet).
  const [nameInput, setNameInput] = useState("");
  const [debouncedName, setDebouncedName] = useState("");
  const [genreOptions, setGenreOptions] = useState<string[]>([]);
  const [genreFilter, setGenreFilter] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedName(nameInput.trim()), NAME_FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [nameInput]);

  // Könyvtárváltáskor a szűrők nem öröklődnek át — más könyvtárban más
  // műfajok léteznek, egy megmaradt szűrő némán üres listát mutatna.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNameInput("");
    setDebouncedName("");
    setGenreFilter("");
  }, [activeId]);

  // --- Könyvtárak és metaadat-elérhetőség betöltése ------------------------
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const [status, all] = await Promise.all([
          apiClient.request<{ available: boolean }>("/metadata/status"),
          apiClient.request<MediaLibrary[]>("/libraries"),
        ]);
        if (cancelled) return;
        setMetadataAvailable(status.available);
        const mine = all.filter((library) => library.kind === kind);
        setLibraries(mine);
        setActiveId(mine.length > 0 ? mine[0].id : null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "A könyvtárak betöltése sikertelen.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [kind]);

  // --- A kiválasztott könyvtár címeinek betöltése ---------------------------
  const fetchTitles = useCallback(
    (libraryId: string, targetPage: number) => {
      const params = new URLSearchParams({ page: String(targetPage), pageSize: String(PAGE_SIZE) });
      if (debouncedName) params.set("q", debouncedName);
      if (genreFilter) params.set("genre", genreFilter);
      return apiClient.request<TitleListPage>(`/libraries/${libraryId}/titles?${params.toString()}`);
    },
    [debouncedName, genreFilter],
  );

  const reloadTitles = useCallback(
    async (libraryId: string) => {
      const data = await fetchTitles(libraryId, 1);
      setTitles(data.titles);
      setTotal(data.total);
      setPage(1);
    },
    [fetchTitles],
  );

  useEffect(() => {
    if (activeId === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTitles([]);
      setTotal(0);
      return;
    }
    let cancelled = false;
    void reloadTitles(activeId).catch((err: unknown) => {
      if (!cancelled) {
        setError(err instanceof ApiError ? err.message : "A címek betöltése sikertelen.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeId, reloadTitles]);

  // A műfaj-szűrő lehetőséglistája a könyvtár tényleges tartalmából (17. fejezet)
  // — újra lekérdezve könyvtárváltáskor és szkennelés után is.
  useEffect(() => {
    if (activeId === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setGenreOptions([]);
      return;
    }
    let cancelled = false;
    apiClient
      .request<string[]>(`/libraries/${activeId}/genres`)
      .then((genres) => {
        if (!cancelled) setGenreOptions(genres);
      })
      .catch(() => {
        /* A műfaj-lista hibája nem akadályozza a böngészést, csak a szűrőt rejti el. */
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, scan?.state]);

  // --- Szkennelés haladásának követése --------------------------------------
  useEffect(() => {
    if (activeId === null || scan?.state !== "RUNNING") {
      return;
    }
    const timer = setInterval(() => {
      void apiClient
        .request<ScanProgress>(`/libraries/${activeId}/scan`)
        .then((progress) => {
          setScan(progress);
          if (progress.state !== "RUNNING") {
            void reloadTitles(activeId);
          }
        })
        .catch(() => {
          /* A haladás-lekérdezés hibája nem szakítja meg a szkennelést. */
        });
    }, SCAN_POLL_MS);
    return () => clearInterval(timer);
  }, [activeId, scan?.state, reloadTitles]);

  async function startScan() {
    if (activeId === null) return;
    setError(null);
    try {
      setScan(
        await apiClient.request<ScanProgress>(`/libraries/${activeId}/scan`, { method: "POST" }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A szkennelés nem indítható.");
    }
  }

  async function loadMore() {
    if (activeId === null || titles.length >= total) return;
    const next = page + 1;
    const data = await fetchTitles(activeId, next);
    setTitles((prev) => [...prev, ...data.titles]);
    setPage(next);
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        Betöltés…
      </div>
    );
  }

  // Onboarding: amíg nincs kijelölt könyvtár, a beállító panel veszi át a helyét.
  if (libraries.length === 0 || managing) {
    return (
      <div className="flex flex-1 flex-col bg-zinc-950">
        {managing && (
          <button
            type="button"
            onClick={() => setManaging(false)}
            className="self-start px-6 pt-4 text-sm text-zinc-400 hover:text-zinc-100"
          >
            ← Vissza a könyvtárhoz
          </button>
        )}
        <LibrarySetupPanel
          kind={kind}
          libraries={libraries}
          metadataAvailable={metadataAvailable}
          onCreated={(library) => {
            setLibraries((prev) => [...prev, library]);
            setActiveId(library.id);
            setManaging(false);
          }}
          onRemoved={(libraryId) => {
            setLibraries((prev) => {
              const next = prev.filter((library) => library.id !== libraryId);
              setActiveId(next.length > 0 ? next[0].id : null);
              return next;
            });
          }}
        />
      </div>
    );
  }

  const featured = titles.length > 0 ? titles[0] : null;
  const hasMore = titles.length < total;

  return (
    <div className="flex flex-1 flex-col bg-zinc-950 text-zinc-50">
      {featured && <Hero title={featured} onOpen={() => setOpenTitleId(featured.id)} />}

      <div className="px-6 pb-8">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
            {heading}
          </h2>

          {libraries.length > 1 && (
            <select
              value={activeId ?? ""}
              onChange={(e) => setActiveId(e.target.value)}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200"
            >
              {libraries.map((library) => (
                <option key={library.id} value={library.id}>
                  {library.name}
                </option>
              ))}
            </select>
          )}

          {/* Kontextuális keresés (17. fejezet): cím-töredék és műfaj-szűrő, külön keresőoldal nélkül. */}
          <div className="relative w-40 sm:w-52">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Cím…"
              aria-label="Cím szerinti szűrés"
              className="h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 pl-8 pr-2 text-xs text-zinc-200 outline-none placeholder:text-zinc-500 focus:border-zinc-500"
            />
          </div>
          {genreOptions.length > 0 && (
            <select
              value={genreFilter}
              onChange={(e) => setGenreFilter(e.target.value)}
              aria-label="Műfaj szerinti szűrés"
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200"
            >
              <option value="">Összes műfaj</option>
              {genreOptions.map((genre) => (
                <option key={genre} value={genre}>
                  {genre}
                </option>
              ))}
            </select>
          )}
          {(debouncedName.length > 0 || genreFilter.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setNameInput("");
                setDebouncedName("");
                setGenreFilter("");
              }}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <XIcon className="h-3.5 w-3.5" />
              Törlés
            </button>
          )}

          <div className="ml-auto flex items-center gap-2">
            {scan?.state === "RUNNING" && (
              <span className="text-xs text-zinc-400">
                Szkennelés… {scan.processed}/{scan.total}
              </span>
            )}
            {scan?.state === "DONE" && (
              <span className="text-xs text-zinc-400">
                Kész: {scan.matched} találat, {scan.unmatched} besorolatlan
              </span>
            )}
            {scan?.state === "FAILED" && (
              <span className="text-xs text-red-300">{scan.error ?? "A szkennelés hibára futott."}</span>
            )}
            <button
              type="button"
              onClick={() => void startScan()}
              disabled={scan?.state === "RUNNING"}
              className="rounded-md border border-zinc-700 px-3 py-1 text-xs hover:bg-zinc-800 disabled:opacity-40"
            >
              Szkennelés
            </button>
            <button
              type="button"
              onClick={() => setManaging(true)}
              className="rounded-md border border-zinc-700 px-3 py-1 text-xs hover:bg-zinc-800"
            >
              Könyvtárak
            </button>
          </div>
        </div>

        {error && (
          <p className="mb-3 rounded-md bg-red-950 px-3 py-2 text-sm text-red-300">{error}</p>
        )}

        {titles.length === 0 ? (
          <p className="text-sm text-zinc-400">
            {debouncedName.length > 0 || genreFilter.length > 0
              ? "Nincs a szűrőknek megfelelő cím."
              : "Ez a könyvtár még üres. Indíts egy szkennelést a tartalom indexeléséhez."}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7">
            {titles.map((title) => (
              <PosterTile
                key={title.id}
                title={title}
                onClick={() => setOpenTitleId(title.id)}
              />
            ))}
          </div>
        )}

        {hasMore && (
          <button
            type="button"
            onClick={() => void loadMore()}
            className="mt-4 rounded-md border border-zinc-700 px-4 py-1.5 text-sm hover:bg-zinc-800"
          >
            Több betöltése
          </button>
        )}
      </div>

      {openTitleId && (
        <TitleDetailModal
          titleId={openTitleId}
          metadataAvailable={metadataAvailable}
          onClose={() => setOpenTitleId(null)}
          onChanged={() => {
            if (activeId) void reloadTitles(activeId);
          }}
        />
      )}
    </div>
  );
}

/**
 * Kiemelt sáv. Az OMDb nem ad fekvő háttérképet, ezért a háttér a *saját*
 * videóból generált képkocka (10.7 alfejezet) — így a sáv ténylegesen a
 * felhasználó tartalmát mutatja, nem egy külső promóképet.
 */
function Hero({ title, onOpen }: { title: TitleSummary; onOpen: () => void }) {
  const backdropUrl = title.backdropFileId
    ? apiClient.buildMediaUrl(`/media/${title.backdropFileId}/thumbnail`)
    : null;

  return (
    <div className="relative mb-6 flex h-64 items-end overflow-hidden sm:h-80">
      {backdropUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- hitelesített, dinamikus tartalom
        <img
          src={backdropUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-60"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-zinc-800 to-zinc-950" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/40 to-transparent" />
      <div className="relative z-10 p-6">
        <p className="mb-1 text-xs uppercase tracking-wider text-zinc-400">Kiemelt</p>
        <h1 className="mb-1 max-w-xl truncate text-2xl font-bold sm:text-3xl">{title.title}</h1>
        <p className="mb-3 flex items-center gap-3 text-xs text-zinc-300">
          {title.year && <span>{title.year}</span>}
          {title.imdbRating !== null && <span>IMDb {title.imdbRating.toFixed(1)}</span>}
          {title.kind === "SERIES" && <span>{title.episodeCount} epizód</span>}
        </p>
        <button
          type="button"
          onClick={onOpen}
          className="flex items-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-semibold text-zinc-900 hover:bg-zinc-200"
        >
          <PlayIcon className="h-4 w-4" />
          Megnyitás
        </button>
      </div>
    </div>
  );
}

function PosterTile({ title, onClick }: { title: TitleSummary; onClick: () => void }) {
  // Ha nincs letöltött borító, a saját videó képkockája a tartalék — így a
  // rács metaadat-szolgáltatás nélkül is használható marad (NFR-2).
  const imageUrl = title.hasPoster
    ? apiClient.buildMediaUrl(`/media-titles/${title.id}/poster`)
    : title.backdropFileId
      ? apiClient.buildMediaUrl(`/media/${title.backdropFileId}/thumbnail`)
      : null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative aspect-[2/3] overflow-hidden rounded-lg bg-zinc-800 text-left shadow-lg ring-1 ring-white/10 transition-transform duration-200 hover:z-10 hover:scale-105 hover:ring-white/30"
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- hitelesített, dinamikus tartalom
        <img src={imageUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <FilmIcon className="h-16 w-16 text-zinc-500" />
        </div>
      )}
      <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-all duration-200 group-hover:bg-black/40 group-hover:opacity-100">
        <div className="rounded-full bg-white/90 p-3">
          <PlayIcon className="h-6 w-6 text-zinc-900" />
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 to-transparent p-2 pt-8">
        <p className="truncate text-sm font-medium text-white">{title.title}</p>
        <p className="flex items-center gap-2 text-xs text-zinc-300">
          {title.year && <span>{title.year}</span>}
          {title.kind === "SERIES" && <span>{title.episodeCount} rész</span>}
        </p>
      </div>
    </button>
  );
}
