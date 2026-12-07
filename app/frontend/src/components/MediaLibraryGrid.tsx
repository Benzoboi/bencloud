"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatCount, formatMonth } from "@/lib/format";
import { isVideo, type FileSummary } from "@/lib/types";
import { FilePreview } from "./FilePreview";
import { useEntryActions, type Entry } from "./files/useEntryActions";
import { useSelection } from "./files/useSelection";
import { SelectionBar } from "./SelectionBar";
import { CheckIcon, ImagesIcon, MoreHorizontalIcon, PlayIcon, SearchIcon, XIcon } from "./icons";
import { MediaViewer } from "./MediaViewer";
import { Button } from "./ui/Button";

/** Elnyeli a felhasználó gépelését, mielőtt a névtöredék-szűrő kérést indítana (17. fejezet). */
const NAME_FILTER_DEBOUNCE_MS = 300;

interface FileListPage {
  files: FileSummary[];
  page: number;
  pageSize: number;
  total: number;
}

interface MonthGroup {
  key: string;
  label: string;
  items: { file: FileSummary; index: number }[];
}

const PAGE_SIZE = 60;

interface MediaLibraryGridProps {
  type: "image" | "video";
  title: string;
  emptyMessage: string;
}

/**
 * A lista a feltöltés ideje szerint csökkenő sorrendű (8. fejezet), így az egy
 * hónapba eső elemek egymás után következnek — a csoportosítás egyetlen
 * lineáris bejárással elvégezhető.
 */
function groupByMonth(files: FileSummary[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  files.forEach((file, index) => {
    const date = new Date(file.createdAt);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, label: formatMonth(date), items: [] };
      groups.push(group);
    }
    group.items.push({ file, index });
  });
  return groups;
}

/**
 * Galéria (9. fejezet, a 11. fejezetben újratervezve): a felhasználó összes
 * fényképe hónapok szerint csoportosítva, sűrű, négyzetes rácsban. A csempéken
 * ugyanaz a helyi menü érhető el, mint a fájlböngészőben.
 */
export function MediaLibraryGrid({ type, title, emptyMessage }: MediaLibraryGridProps) {
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const selection = useSelection();

  // Kontextuális keresés (17. fejezet): a Galéria fejlécébe épített névtöredék-
  // és felvételi dátumtartomány-szűrő, külön keresőoldal nélkül. A dátumszűrők
  // csak fényképeknél értelmezettek (a `takenAt` csak azoknál töltődik ki).
  const [nameInput, setNameInput] = useState("");
  const [debouncedName, setDebouncedName] = useState("");
  const [takenFrom, setTakenFrom] = useState("");
  const [takenTo, setTakenTo] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedName(nameInput.trim()), NAME_FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [nameInput]);

  const hasActiveFilters = type === "image" && (debouncedName.length > 0 || takenFrom.length > 0 || takenTo.length > 0);

  const fetchPage = useCallback(
    (targetPage: number) => {
      // A hónapok szerinti csoportosítás (groupByMonth) a feltöltés ideje szerint csökkenő
      // sorrendre épül — a 12. fejezetben bevezetett rendezés óta a végpont alapértelmezése a
      // név szerinti sorrend, ezért ezt kifejezetten kérni kell.
      const params = new URLSearchParams({
        type,
        page: String(targetPage),
        pageSize: String(PAGE_SIZE),
        sortBy: "createdAt",
        sortDir: "desc",
      });
      if (type === "image") {
        if (debouncedName) params.set("q", debouncedName);
        if (takenFrom) params.set("takenFrom", takenFrom);
        if (takenTo) params.set("takenTo", takenTo);
      }
      return apiClient.request<FileListPage>(`/files?${params.toString()}`);
    },
    [type, debouncedName, takenFrom, takenTo],
  );

  useEffect(() => {
    let cancelled = false;
    // Adatbetöltés csatoláskor, típusváltáskor, illetve szűrőváltozáskor ("fetch-on-mount", 9. fejezet).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchPage(1)
      .then((data) => {
        if (cancelled) return;
        setFiles(data.files);
        setTotal(data.total);
        setPage(1);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : "Ismeretlen hiba történt.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchPage]);

  const hasMore = files.length < total;
  const groups = useMemo(() => groupByMonth(files), [files]);

  const loadMore = useCallback(async (): Promise<boolean> => {
    if (files.length >= total) return false;
    const nextPage = page + 1;
    const data = await fetchPage(nextPage);
    setFiles((previous) => [...previous, ...data.files]);
    setPage(nextPage);
    return data.files.length > 0;
  }, [fetchPage, files.length, page, total]);

  function removeFile(fileId: string) {
    setFiles((previous) => previous.filter((candidate) => candidate.id !== fileId));
    setTotal((current) => Math.max(0, current - 1));
  }

  const actions = useEntryActions({
    onOpen: (entry: Entry) => {
      if (entry.kind !== "file") return;
      const index = files.findIndex((candidate) => candidate.id === entry.file.id);
      if (index !== -1) setViewerIndex(index);
    },
    onRenamed: (entry, newName) => {
      if (entry.kind !== "file") return;
      setFiles((previous) => previous.map((f) => (f.id === entry.file.id ? { ...f, name: newName } : f)));
    },
    onDeleted: (entry) => {
      if (entry.kind === "file") removeFile(entry.file.id);
    },
    onMovedOrCopied: () => {
      // A galéria kizárólag a képeket/videókat listázza — egy áthelyezett fájl
      // más mappába kerülve is a felhasználóé marad, ezért a listából nem távolítjuk el.
    },
  });

  function handleViewerDeleted(file: FileSummary) {
    const remaining = files.length - 1;
    removeFile(file.id);
    setViewerIndex((current) => (current === null || remaining <= 0 ? null : Math.min(current, remaining - 1)));
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 h-5 text-sm text-muted">
          {!loading && total > 0 ? `${formatCount(total)} ${type === "image" ? "fénykép" : "videó"}` : ""}
        </p>

        {type === "image" && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="relative w-full max-w-[15rem]">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                value={nameInput}
                onChange={(event) => setNameInput(event.target.value)}
                placeholder="Fájlnév…"
                aria-label="Fájlnév szerinti szűrés"
                className="h-9 w-full rounded-lg border border-line bg-surface-muted pl-9 pr-3 text-sm text-foreground outline-none transition placeholder:text-muted focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent/15"
              />
            </div>
            <label className="flex items-center gap-1.5 text-sm text-muted">
              Mikor készült:
              <input
                type="date"
                value={takenFrom}
                onChange={(event) => setTakenFrom(event.target.value)}
                aria-label="Felvétel dátuma, kezdete"
                max={takenTo || undefined}
                className="h-9 rounded-lg border border-line bg-surface-muted px-2 text-sm text-foreground outline-none transition focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent/15"
              />
            </label>
            <span className="text-sm text-muted">–</span>
            <input
              type="date"
              value={takenTo}
              onChange={(event) => setTakenTo(event.target.value)}
              aria-label="Felvétel dátuma, vége"
              min={takenFrom || undefined}
              className="h-9 rounded-lg border border-line bg-surface-muted px-2 text-sm text-foreground outline-none transition focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent/15"
            />
            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setNameInput("");
                  setDebouncedName("");
                  setTakenFrom("");
                  setTakenTo("");
                }}
              >
                <XIcon className="h-4 w-4" />
                Szűrők törlése
              </Button>
            )}
          </div>
        )}
      </header>

      {error && <p className="mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      {selection.active && (
        <SelectionBar
          entries={files.filter((f) => selection.isSelected(f.id)).map((file): Entry => ({ kind: "file", file }))}
          onClear={selection.clear}
          onDeleted={(deletedIds) => {
            setFiles((previous) => previous.filter((f) => !deletedIds.has(f.id)));
            setTotal((current) => Math.max(0, current - deletedIds.size));
            selection.clear();
          }}
          onMoved={selection.clear}
        />
      )}

      {loading ? (
        <div role="status" aria-label="Betöltés">
          <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-1.5 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8" aria-hidden="true">
            {Array.from({ length: 16 }, (_, index) => (
              <div key={index} className="aspect-square animate-pulse rounded-md bg-surface-hover sm:rounded-lg" />
            ))}
          </div>
        </div>
      ) : files.length === 0 ? (
        !error && (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
            <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <ImagesIcon className="h-6 w-6" />
            </span>
            <h2 className="text-base font-semibold">{hasActiveFilters ? "Nincs a szűrőknek megfelelő fénykép." : emptyMessage}</h2>
            <p className="mt-1 max-w-sm text-sm text-muted">
              {hasActiveFilters
                ? "Próbálj más fájlnevet vagy tágabb dátumtartományt."
                : "A mappáidba feltöltött képek automatikusan itt is megjelennek."}
            </p>
          </div>
        )
      ) : (
        groups.map((group) => (
          <section key={group.key} className="mb-8">
            <h2 className="sticky top-14 z-10 -mx-1 mb-3 bg-background/85 px-1 py-1.5 text-sm font-semibold backdrop-blur lg:top-0">
              {group.label}
            </h2>
            <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-1.5 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8">
              {group.items.map(({ file, index }) => {
                const entry: Entry = { kind: "file", file };
                return (
                  <GalleryTile
                    key={file.id}
                    file={file}
                    highlighted={actions.menuEntryId === file.id}
                    selected={selection.isSelected(file.id)}
                    selectionActive={selection.active}
                    onOpen={() => setViewerIndex(index)}
                    onToggleSelect={() => selection.toggle(file.id)}
                    onContextMenu={(event) => actions.openMenu(event, entry)}
                    onMenuButton={(element) => actions.openMenuFromButton(element, entry)}
                    onKeyDown={(event) => actions.handleKeyDown(event, entry)}
                  />
                );
              })}
            </div>
          </section>
        ))
      )}

      {hasMore && !loading && (
        <div className="mt-2 flex justify-center">
          <Button variant="secondary" onClick={() => void loadMore()}>
            Több betöltése
          </Button>
        </div>
      )}

      {viewerIndex !== null && files[viewerIndex] && (
        <MediaViewer
          files={files}
          index={viewerIndex}
          onIndexChange={setViewerIndex}
          onClose={() => setViewerIndex(null)}
          onDeleted={handleViewerDeleted}
          hasMore={hasMore}
          onRequestMore={loadMore}
        />
      )}

      {actions.elements}
    </div>
  );
}

interface GalleryTileProps {
  file: FileSummary;
  highlighted: boolean;
  selected: boolean;
  selectionActive: boolean;
  onOpen: () => void;
  onToggleSelect: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
  onMenuButton: (element: HTMLElement) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
}

function GalleryTile({
  file,
  highlighted,
  selected,
  selectionActive,
  onOpen,
  onToggleSelect,
  onContextMenu,
  onMenuButton,
  onKeyDown,
}: GalleryTileProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={file.name}
      data-highlighted={highlighted || undefined}
      data-selected={selected || undefined}
      onClick={onOpen}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
      className="group relative aspect-square cursor-pointer select-none overflow-hidden rounded-md bg-surface-muted outline-none focus-visible:ring-4 focus-visible:ring-accent/40 data-[highlighted]:ring-4 data-[highlighted]:ring-accent/40 data-[selected]:ring-4 data-[selected]:ring-accent/40 sm:rounded-lg"
    >
      <FilePreview
        file={file}
        className="h-full w-full transition-transform duration-300 ease-out group-hover:scale-[1.04]"
        iconClassName="h-8 w-8"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/15 opacity-0 transition-opacity group-hover:opacity-100" />
      {isVideo(file.mimeType) && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white">
          <PlayIcon className="h-3 w-3 translate-x-px" />
        </span>
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        aria-label={selected ? `${file.name} kijelölésének megszüntetése` : `${file.name} kijelölése`}
        onClick={(event) => {
          event.stopPropagation();
          onToggleSelect();
        }}
        onKeyDown={(event) => event.stopPropagation()}
        className={`absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-md border-2 backdrop-blur transition-colors ${
          selected ? "border-accent bg-accent text-accent-foreground" : "border-white/70 bg-black/25 text-transparent hover:border-white"
        } ${selectionActive ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
      >
        <CheckIcon className="h-3 w-3" />
      </button>
      <button
        type="button"
        aria-label={`Műveletek: ${file.name}`}
        aria-haspopup="menu"
        onClick={(event) => {
          event.stopPropagation();
          onMenuButton(event.currentTarget);
        }}
        onKeyDown={(event) => event.stopPropagation()}
        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-black/45 text-white opacity-0 backdrop-blur transition-opacity focus-visible:opacity-100 group-hover:opacity-100 group-data-[highlighted]:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <MoreHorizontalIcon className="h-4 w-4" />
      </button>
    </div>
  );
}
