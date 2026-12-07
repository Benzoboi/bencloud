"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import {
  episodeLabel,
  type EpisodeInfo,
  type FileSummary,
  type MetadataSearchHit,
  type TitleDetail,
} from "@/lib/types";
import { MediaViewer } from "./MediaViewer";
import { FilmIcon, PlayIcon } from "./icons";

interface TitleDetailModalProps {
  titleId: string;
  onClose: () => void;
  /** A kézi újrapárosítás után a hívó frissítheti a rácsot. */
  onChanged: () => void;
  metadataAvailable: boolean;
}

/**
 * Film-/sorozat-adatlap (10.7 alfejezet).
 *
 * A lejátszás a meglévő `MediaViewer`-t (és azon keresztül a `VideoPlayer`-t)
 * használja: a médiakönyvtár nem vezet be külön lejátszót, csak kiválasztja,
 * melyik fájl induljon el.
 */
export function TitleDetailModal({
  titleId,
  onClose,
  onChanged,
  metadataAvailable,
}: TitleDetailModalProps) {
  const [detail, setDetail] = useState<TitleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<FileSummary | null>(null);
  const [rematchOpen, setRematchOpen] = useState(false);
  const [openEpisodeId, setOpenEpisodeId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDetail(await apiClient.request<TitleDetail>(`/media-titles/${titleId}`));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Az adatlap betöltése sikertelen.");
    } finally {
      setLoading(false);
    }
  }, [titleId]);

  useEffect(() => {
    // Adatlap betöltése megnyitáskor (fetch-on-mount, 9. fejezet).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !playing) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, playing]);

  /** A lejátszáshoz a `MediaViewer` teljes `FileSummary`-t vár, ezért lekérjük. */
  async function play(fileId: string) {
    try {
      setPlaying(await apiClient.request<FileSummary>(`/files/${fileId}`));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A lejátszás nem indítható.");
    }
  }

  /** Az epizód-leírás késleltetett betöltése (10.4 alfejezet). */
  async function toggleEpisode(episode: EpisodeInfo) {
    if (openEpisodeId === episode.id) {
      setOpenEpisodeId(null);
      return;
    }
    setOpenEpisodeId(episode.id);
    if (episode.plot === null) {
      try {
        const loaded = await apiClient.request<EpisodeInfo>(`/media-episodes/${episode.id}`);
        setDetail((prev) =>
          prev
            ? { ...prev, episodes: prev.episodes.map((e) => (e.id === loaded.id ? loaded : e)) }
            : prev,
        );
      } catch {
        // A leírás hiánya nem hiba: az epizód enélkül is lejátszható.
      }
    }
  }

  if (playing) {
    return (
      <MediaViewer files={[playing]} index={0} onClose={() => setPlaying(null)} />
    );
  }

  const posterUrl = detail?.hasPoster
    ? apiClient.buildMediaUrl(`/media-titles/${detail.id}/poster`)
    : null;
  const backdropUrl = detail?.backdropFileId
    ? apiClient.buildMediaUrl(`/media/${detail.backdropFileId}/thumbnail`)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 sm:p-8"
      onClick={onClose}
    >
      <div
        className="mx-auto w-full max-w-3xl overflow-hidden rounded-lg bg-zinc-900 text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {loading && <p className="p-6 text-sm text-zinc-400">Betöltés…</p>}
        {error && <p className="m-6 rounded-md bg-red-950 px-3 py-2 text-sm text-red-300">{error}</p>}

        {detail && (
          <>
            {/* Fejléc: háttérként a saját videóból generált képkocka (10.7 alfejezet). */}
            <div className="relative h-40 sm:h-48">
              {backdropUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- hitelesített, dinamikus tartalom
                <img src={backdropUrl} alt="" className="h-full w-full object-cover opacity-50" />
              ) : (
                <div className="h-full w-full bg-gradient-to-br from-zinc-700 to-zinc-900" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-900 to-transparent" />
              <button
                type="button"
                onClick={onClose}
                className="absolute right-3 top-3 rounded-md border border-zinc-600 bg-black/40 px-3 py-1 text-sm hover:bg-black/70"
              >
                Bezárás
              </button>
            </div>

            <div className="flex gap-4 p-5 sm:gap-6">
              <div className="hidden w-32 shrink-0 sm:block">
                {posterUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- hitelesített, dinamikus tartalom
                  <img
                    src={posterUrl}
                    alt=""
                    className="aspect-[2/3] w-full rounded-md object-cover shadow-lg"
                  />
                ) : (
                  <div className="flex aspect-[2/3] w-full items-center justify-center rounded-md bg-zinc-800">
                    <FilmIcon className="h-10 w-10 text-zinc-600" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-bold">{detail.title}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                  {detail.year && <span>{detail.year}</span>}
                  {detail.runtime && <span>{detail.runtime}</span>}
                  {detail.imdbRating !== null && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                      IMDb {detail.imdbRating.toFixed(1)}
                    </span>
                  )}
                  {detail.kind === "SERIES" && <span>{detail.episodeCount} epizód</span>}
                  {detail.matchStatus === "UNMATCHED" && (
                    <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-zinc-300">
                      nincs metaadat
                    </span>
                  )}
                </p>

                {detail.genres.length > 0 && (
                  <p className="mt-2 text-xs text-zinc-400">{detail.genres.join(" · ")}</p>
                )}

                {detail.plot && <p className="mt-3 text-sm leading-relaxed">{detail.plot}</p>}

                {detail.director && (
                  <p className="mt-3 text-xs text-zinc-400">
                    <span className="text-zinc-500">Rendező: </span>
                    {detail.director}
                  </p>
                )}
                {detail.actors && (
                  <p className="mt-1 text-xs text-zinc-400">
                    <span className="text-zinc-500">Szereplők: </span>
                    {detail.actors}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  {detail.kind === "MOVIE" && detail.fileId && (
                    <button
                      type="button"
                      onClick={() => void play(detail.fileId as string)}
                      className="flex items-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-semibold text-zinc-900 hover:bg-zinc-200"
                    >
                      <PlayIcon className="h-4 w-4" />
                      Lejátszás
                    </button>
                  )}
                  {metadataAvailable && (
                    <button
                      type="button"
                      onClick={() => setRematchOpen(true)}
                      className="rounded-md border border-zinc-600 px-4 py-2 text-sm hover:bg-zinc-800"
                    >
                      Nem ez a {detail.kind === "MOVIE" ? "film" : "sorozat"}?
                    </button>
                  )}
                </div>
              </div>
            </div>

            {detail.kind === "SERIES" && detail.episodes.length > 0 && (
              <EpisodeList
                episodes={detail.episodes}
                openEpisodeId={openEpisodeId}
                onToggle={(episode) => void toggleEpisode(episode)}
                onPlay={(fileId) => void play(fileId)}
              />
            )}
          </>
        )}
      </div>

      {rematchOpen && detail && (
        <RematchDialog
          titleId={detail.id}
          kind={detail.kind === "MOVIE" ? "movie" : "series"}
          initialQuery={detail.parsedTitle}
          onClose={() => setRematchOpen(false)}
          onMatched={() => {
            setRematchOpen(false);
            void load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

interface EpisodeListProps {
  episodes: EpisodeInfo[];
  openEpisodeId: string | null;
  onToggle: (episode: EpisodeInfo) => void;
  onPlay: (fileId: string) => void;
}

function EpisodeList({ episodes, openEpisodeId, onToggle, onPlay }: EpisodeListProps) {
  const seasons = [...new Set(episodes.map((episode) => episode.season))].sort((a, b) => a - b);

  return (
    <div className="border-t border-zinc-800 p-5">
      {seasons.map((season) => (
        <div key={season} className="mb-4 last:mb-0">
          <h3 className="mb-2 text-sm font-semibold text-zinc-300">{season}. évad</h3>
          <ul className="space-y-1">
            {episodes
              .filter((episode) => episode.season === season)
              .map((episode) => (
                <li key={episode.id} className="rounded-md bg-zinc-800/60">
                  <div className="flex items-center gap-2 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onPlay(episode.fileId)}
                      aria-label="Lejátszás"
                      className="shrink-0 rounded-full bg-white/90 p-1.5 text-zinc-900 hover:bg-white"
                    >
                      <PlayIcon className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggle(episode)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="text-xs text-zinc-500">{episodeLabel(episode)}</span>{" "}
                      <span className="text-sm">{episode.name ?? "Ismeretlen epizód"}</span>
                    </button>
                    {episode.imdbRating !== null && (
                      <span className="shrink-0 text-xs text-amber-300">
                        {episode.imdbRating.toFixed(1)}
                      </span>
                    )}
                  </div>
                  {openEpisodeId === episode.id && (
                    <p className="px-3 pb-2 text-xs leading-relaxed text-zinc-400">
                      {episode.plot ?? "Ehhez az epizódhoz nem érhető el leírás."}
                    </p>
                  )}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

interface RematchDialogProps {
  titleId: string;
  kind: "movie" | "series";
  initialQuery: string;
  onClose: () => void;
  onMatched: () => void;
}

/**
 * Kézi újrapárosítás (10.6 alfejezet): a fájlnév-heurisztika hibáit a
 * felhasználó egy keresőn keresztül javíthatja. A javított párosítás
 * `MANUAL` státuszt kap, amit az ismételt szkennelés nem ír felül.
 */
function RematchDialog({ titleId, kind, initialQuery, onClose, onMatched }: RematchDialogProps) {
  const [query, setQuery] = useState(initialQuery);
  const [hits, setHits] = useState<MetadataSearchHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setHits(
        await apiClient.request<MetadataSearchHit[]>(
          `/metadata/search?q=${encodeURIComponent(query)}&kind=${kind}`,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A keresés sikertelen.");
    } finally {
      setBusy(false);
    }
  }

  async function choose(imdbId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.request(`/media-titles/${titleId}/match`, {
        method: "PATCH",
        body: JSON.stringify({ imdbId }),
      });
      onMatched();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A párosítás sikertelen.");
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/70 p-4 sm:p-10"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-lg bg-zinc-900 p-5 text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-3 text-base font-semibold">Helyes találat kiválasztása</h3>
        <form onSubmit={search} className="mb-3 flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm"
            placeholder="Cím…"
          />
          <button
            type="submit"
            disabled={busy || query.trim().length < 2}
            className="rounded-md bg-white px-3 py-2 text-sm font-semibold text-zinc-900 disabled:opacity-40"
          >
            Keresés
          </button>
        </form>

        {error && <p className="mb-3 rounded-md bg-red-950 px-3 py-2 text-sm text-red-300">{error}</p>}

        {hits !== null && hits.length === 0 && (
          <p className="text-sm text-zinc-400">Nincs találat erre a címre.</p>
        )}

        <ul className="max-h-72 space-y-1 overflow-y-auto">
          {hits?.map((hit) => (
            <li key={hit.imdbId}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void choose(hit.imdbId)}
                className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-zinc-800 disabled:opacity-50"
              >
                {hit.posterUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- külső, egyszeri előnézeti kép a találati listában
                  <img src={hit.posterUrl} alt="" className="h-16 w-11 shrink-0 rounded object-cover" />
                ) : (
                  <div className="flex h-16 w-11 shrink-0 items-center justify-center rounded bg-zinc-800">
                    <FilmIcon className="h-5 w-5 text-zinc-600" />
                  </div>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm">{hit.title}</span>
                  <span className="block text-xs text-zinc-400">{hit.year ?? ""}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={onClose}
          className="mt-3 w-full rounded-md border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-800"
        >
          Mégse
        </button>
      </div>
    </div>
  );
}
