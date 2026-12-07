"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import { folderIconColorClass, type SearchResults } from "@/lib/types";
import { FileGenericIcon, FolderIcon, SearchIcon, XIcon } from "./icons";

const DEBOUNCE_MS = 300;
const PREVIEW_LIMIT = 20;

/**
 * A Fájlok oldal fejlécébe épített keresőmező (17. fejezet, korábban külön
 * "Keresés" menüpont és `/search` oldal volt). A találatok egy lenyíló
 * panelben jelennek meg, kattintásra a keresés a fájlt/mappát tartalmazó
 * mappába navigál — nincs önálló, teljes képernyős találati oldal.
 *
 * Dokumentált egyszerűsítés: a panel legfeljebb {@link PREVIEW_LIMIT} mappát és
 * ugyanennyi fájlt mutat típusonként, lapozás nélkül — egy személyes fájltár
 * névtöredékes keresésénél ez a gyakorlatban elegendő, és elkerüli egy teljes
 * találati oldal fenntartását egyetlen, ritkán ilyen sok találatot hozó funkcióért.
 */
export function FileSearchBox() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [data, setData] = useState<SearchResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (debouncedQuery.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setData(null);
      setError(null);
      return;
    }
    let cancelled = false;
    apiClient
      .request<SearchResults>(`/search?q=${encodeURIComponent(debouncedQuery)}&pageSize=${PREVIEW_LIMIT}`)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "A keresés sikertelen.");
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  function close() {
    setOpen(false);
    setQuery("");
    setDebouncedQuery("");
    setData(null);
  }

  const showPanel = open && debouncedQuery.length > 0;
  const isEmpty = data && data.folders.length === 0 && data.files.length === 0;

  return (
    <div ref={containerRef} className="relative">
      {open ? (
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
            }}
            placeholder="Fájlok és mappák neve…"
            aria-label="Fájlok és mappák neve"
            autoFocus
            className="h-9 w-56 rounded-lg border border-line bg-surface-muted pl-9 pr-8 text-sm text-foreground outline-none transition placeholder:text-muted focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent/15 sm:w-72"
          />
          <button
            type="button"
            aria-label="Keresés bezárása"
            onClick={close}
            className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-muted hover:bg-surface-hover hover:text-foreground"
          >
            <XIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-label="Keresés"
          onClick={() => setOpen(true)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-foreground shadow-xs transition hover:bg-surface-hover"
        >
          <SearchIcon className="h-4 w-4" />
        </button>
      )}

      {showPanel && (
        <div
          role="listbox"
          aria-label="Keresési találatok"
          className="absolute right-0 top-[calc(100%+6px)] z-30 max-h-[70vh] w-80 overflow-y-auto rounded-lg border border-line bg-surface py-2 shadow-elevated animate-pop-in sm:w-96"
        >
          {error && <p className="px-3 py-2 text-sm text-danger">{error}</p>}
          {!data && !error && <p className="px-3 py-2 text-sm text-muted">Keresés…</p>}
          {data && isEmpty && <p className="px-3 py-2 text-sm text-muted">Nincs találat.</p>}

          {data && data.folders.length > 0 && (
            <div className="mb-1">
              <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted">
                Mappák {data.totalFolders > data.folders.length && `(${data.folders.length}/${data.totalFolders})`}
              </p>
              {data.folders.map((folder) => (
                <Link
                  key={folder.id}
                  href={`/folders/${folder.id}`}
                  onClick={close}
                  className="flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-surface-hover"
                >
                  <FolderIcon className={`h-4 w-4 shrink-0 ${folderIconColorClass(folder.color)}`} />
                  <span className="truncate">{folder.name}</span>
                </Link>
              ))}
            </div>
          )}

          {data && data.files.length > 0 && (
            <div>
              <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted">
                Fájlok {data.totalFiles > data.files.length && `(${data.files.length}/${data.totalFiles})`}
              </p>
              {data.files.map((file) => (
                <Link
                  key={file.id}
                  href={`/folders/${file.folderId}`}
                  onClick={close}
                  className="flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-surface-hover"
                >
                  <FileGenericIcon className="h-4 w-4 shrink-0 text-muted" />
                  <span className="truncate">{file.name}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
