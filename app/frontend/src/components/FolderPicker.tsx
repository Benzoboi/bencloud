"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import type { FolderContents, FolderSummary, RootContents, SharedWithMe } from "@/lib/types";
import { FolderIcon, ChevronRightIcon } from "./icons";

interface FolderPickerProps {
  /** A kiválasztott mappa azonosítója, vagy `null`, ha még nincs választás. */
  value: string | null;
  onChange: (folder: FolderSummary | null) => void;
}

type RootMode = "own" | "shared";

/**
 * A választás modellje szándékosan egyszerű: **a kiválasztott mappa mindig az,
 * amelyikben éppen állunk**. Így nincs külön "belépés" és "kijelölés" művelet,
 * ami a két kattintás közti különbséget megmagyarázhatatlanná tenné.
 */
type Crumb = FolderSummary;

/**
 * Mappaválasztó a médiakönyvtár kijelöléséhez (10.7 alfejezet).
 *
 * A meglévő `/folders/root` és `/folders/:id/contents` végpontokra épül — nem
 * vezet be új API-t —, és kizárólag mappákat jelenít meg: a könyvtár gyökere
 * mindig egy mappa, a benne lévő fájlok itt irrelevánsak.
 */
export function FolderPicker({ value, onChange }: FolderPickerProps) {
  const [mode, setMode] = useState<RootMode>("own");
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const [folders, setFolders] = useState<FolderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const currentId = crumbs.length > 0 ? crumbs[crumbs.length - 1].id : null;
  const atRoot = currentId === null;

  const load = useCallback(async (folderId: string | null, rootMode: RootMode) => {
    setLoading(true);
    setError(null);
    try {
      if (folderId === null) {
        // A gyökérszinten a mód dönti el, kinek a mappáit látjuk — egy szinttel lejjebb
        // (bármelyik módból nyitva) már mindig a szokásos, jogosultság-ellenőrzött
        // mappatartalom-végpont szolgál ki, mert a `listContents` a megosztott
        // (közvetlen vagy örökölt, 12.1 alfejezet) mappákra is helyesen működik.
        if (rootMode === "own") {
          const data = await apiClient.request<RootContents>("/folders/root?pageSize=200");
          setFolders(data.folders);
        } else {
          const data = await apiClient.request<SharedWithMe>("/shared-with-me");
          setFolders(data.folders);
        }
      } else {
        const data = await apiClient.request<FolderContents>(
          `/folders/${folderId}/contents?pageSize=200`,
        );
        setFolders(data.folders);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A mappák betöltése sikertelen.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Adatbetöltés csatoláskor, illetve mappaváltáskor — ugyanaz a "fetch-on-mount"
    // minta, amit a FolderBrowser és a MediaLibraryGrid is használ (9. fejezet).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(currentId, mode);
  }, [load, currentId, mode]);

  function enter(folder: FolderSummary) {
    setCrumbs((prev) => [...prev, folder]);
    onChange(folder);
  }

  function goTo(index: number) {
    // -1: vissza a gyökérszintre, ahol nincs kiválasztott mappa.
    const next = crumbs.slice(0, index + 1);
    setCrumbs(next);
    onChange(next.length > 0 ? next[next.length - 1] : null);
  }

  function changeMode(next: RootMode) {
    if (next === mode) return;
    setMode(next);
    setCrumbs([]);
    onChange(null);
  }

  return (
    <div className="rounded-md border border-zinc-700 bg-zinc-900">
      {atRoot && (
        <div role="tablist" aria-label="Mappák forrása" className="flex border-b border-zinc-800 text-xs">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "own"}
            onClick={() => changeMode("own")}
            className={`flex-1 px-3 py-2 text-center ${
              mode === "own" ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Saját mappák
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "shared"}
            onClick={() => changeMode("shared")}
            className={`flex-1 px-3 py-2 text-center ${
              mode === "shared" ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Megosztva velem
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800 px-3 py-2 text-xs text-zinc-400">
        <button type="button" onClick={() => goTo(-1)} className="hover:text-zinc-100">
          Gyökér
        </button>
        {crumbs.map((crumb, index) => (
          <span key={crumb.id} className="flex items-center gap-1">
            <ChevronRightIcon className="h-3 w-3" />
            <button
              type="button"
              onClick={() => goTo(index)}
              className={
                index === crumbs.length - 1 ? "text-zinc-100" : "hover:text-zinc-100"
              }
            >
              {crumb.name}
            </button>
          </span>
        ))}
      </div>

      <div className="max-h-56 overflow-y-auto p-2">
        {error && <p className="px-2 py-1 text-sm text-red-300">{error}</p>}
        {loading ? (
          <p className="px-2 py-1 text-sm text-zinc-400">Betöltés…</p>
        ) : folders.length === 0 ? (
          <p className="px-2 py-1 text-sm text-zinc-500">
            {atRoot && mode === "shared"
              ? "Még senki sem osztott meg veled mappát."
              : "Ez a mappa nem tartalmaz további almappát."}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {folders.map((folder) => (
              <li key={folder.id}>
                <button
                  type="button"
                  onClick={() => enter(folder)}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${
                    value === folder.id
                      ? "bg-zinc-700 text-zinc-50"
                      : "text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  <FolderIcon className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">{folder.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="border-t border-zinc-800 px-3 py-2 text-xs text-zinc-500">
        {value === null
          ? "Válassz egy mappát a listából."
          : `Kiválasztva: ${crumbs[crumbs.length - 1]?.name ?? ""} — a szkennelés az almappákra is kiterjed.`}
      </p>
    </div>
  );
}
