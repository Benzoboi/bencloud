"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatCount } from "@/lib/format";
import type { FileSummary, FolderContents, FolderSummary, RootContents, SortDirection, SortField } from "@/lib/types";
import { EntryTile } from "./EntryTile";
import { FileSearchBox } from "./FileSearchBox";
import { entryId, entryName, useEntryActions, type Entry } from "./files/useEntryActions";
import { useSelection } from "./files/useSelection";
import { SelectionBar } from "./SelectionBar";
import {
  ArrowsUpDownIcon,
  ChevronRightIcon,
  CloseIcon,
  FolderPlusIcon,
  GridIcon,
  InfoIcon,
  ListIcon,
  UploadIcon,
} from "./icons";
import { MediaViewer } from "./MediaViewer";
import { Button } from "./ui/Button";
import type { ContextMenuEntry } from "./ui/ContextMenu";
import { PromptDialog } from "./ui/Dialog";
import { useToast } from "./ui/Toast";

type ViewMode = "grid" | "list";

interface UploadTask {
  id: string;
  name: string;
  progress: number;
  error?: string;
}

const PAGE_SIZE = 100;
const VIEW_MODE_STORAGE_KEY = "benzolak.viewMode";
const FOLDER_GRID = "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
const FILE_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6";
const SORT_OPTIONS: { sortBy: SortField; sortDir: SortDirection; label: string }[] = [
  { sortBy: "name", sortDir: "asc", label: "Név (A–Z)" },
  { sortBy: "name", sortDir: "desc", label: "Név (Z–A)" },
  { sortBy: "createdAt", sortDir: "desc", label: "Legújabb elöl" },
  { sortBy: "createdAt", sortDir: "asc", label: "Legrégebbi elöl" },
  { sortBy: "sizeBytes", sortDir: "desc", label: "Legnagyobb elöl" },
  { sortBy: "sizeBytes", sortDir: "asc", label: "Legkisebb elöl" },
];

function readStoredViewMode(): ViewMode {
  try {
    return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

/**
 * Mappaböngésző (9. fejezet, a 11. és 12. fejezetben bővítve).
 *
 * A mappák és a fájlok külön szakaszban jelennek meg, a műveletek (megnyitás,
 * letöltés, átnevezés, áthelyezés, másolás, megosztás, információ, törlés)
 * helyi menüből és gyorsbillentyűkkel érhetők el. Az üres terület jobb
 * kattintása a mappára vonatkozó műveleteket kínálja (új mappa, feltöltés,
 * mappa információi). A jogosultság-öröklés (12.1 alfejezet) miatt ugyanez a
 * komponens szolgálja ki a saját ÉS a megosztott mappák böngészését is — a
 * kliens nem tesz köztük különbséget, a szerver dönti el, mit láthat a
 * felhasználó.
 */
export function FolderBrowser({ folderId }: { folderId: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [folders, setFolders] = useState<FolderSummary[]>([]);
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [totalFolders, setTotalFolders] = useState(0);
  const [totalFiles, setTotalFiles] = useState(0);
  const [page, setPage] = useState(1);
  const [breadcrumb, setBreadcrumb] = useState<FolderSummary[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);
  const [sort, setSort] = useState<{ sortBy: SortField; sortDir: SortDirection }>({ sortBy: "name", sortDir: "asc" });
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [dragDepth, setDragDepth] = useState(0);
  const [dragPayload, setDragPayload] = useState<Entry[] | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selection = useSelection();

  const loadPage = useCallback(
    async (targetPage: number): Promise<FolderContents> => {
      const sortQuery = `sortBy=${sort.sortBy}&sortDir=${sort.sortDir}`;
      if (folderId) {
        return apiClient.request<FolderContents>(
          `/folders/${folderId}/contents?page=${targetPage}&pageSize=${PAGE_SIZE}&${sortQuery}`,
        );
      }
      const root = await apiClient.request<RootContents>(
        `/folders/root?page=${targetPage}&pageSize=${PAGE_SIZE}&${sortQuery}`,
      );
      return { ...root, files: [], totalFiles: 0 };
    },
    [folderId, sort],
  );

  const loadBreadcrumb = useCallback(async (id: string): Promise<FolderSummary[]> => {
    const chain: FolderSummary[] = [];
    let currentId: string | null = id;
    while (currentId) {
      const ancestor: FolderSummary = await apiClient.request<FolderSummary>(`/folders/${currentId}`);
      chain.unshift(ancestor);
      currentId = ancestor.parentId;
    }
    return chain;
  }, []);

  /** `silent`: háttérben frissít (pl. feltöltés után), a tartalom helyére nem kerül töltőanimáció. */
  const refresh = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!options.silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const [contents, chain] = await Promise.all([
          loadPage(1),
          folderId ? loadBreadcrumb(folderId) : Promise.resolve<FolderSummary[]>([]),
        ]);
        setFolders(contents.folders);
        setFiles(contents.files);
        setTotalFolders(contents.totalFolders);
        setTotalFiles(contents.totalFiles);
        setPage(1);
        setBreadcrumb(chain);
        setLoadError(null);
      } catch (err) {
        const message = err instanceof ApiError ? err.message : "A mappa tartalma nem tölthető be.";
        if (options.silent) toast.show(message, "error");
        else setLoadError(message);
      } finally {
        if (!options.silent) setLoading(false);
      }
    },
    [folderId, loadPage, loadBreadcrumb, toast],
  );

  useEffect(() => {
    // Adatbetöltés csatoláskor, mappaváltáskor és rendezésváltáskor ("fetch-on-mount", 9. fejezet).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    selection.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  const currentFolder = folderId ? (breadcrumb[breadcrumb.length - 1] ?? null) : null;
  const hasMore = folders.length < totalFolders || files.length < totalFiles;

  function openEntry(entry: Entry) {
    if (entry.kind === "folder") {
      router.push(`/folders/${entry.folder.id}`);
      return;
    }
    const index = files.findIndex((candidate) => candidate.id === entry.file.id);
    if (index !== -1) setViewerIndex(index);
  }

  function removeFileFromList(fileId: string) {
    setFiles((previous) => previous.filter((candidate) => candidate.id !== fileId));
    setTotalFiles((total) => Math.max(0, total - 1));
  }

  const actions = useEntryActions({
    onOpen: openEntry,
    onRenamed: (entry, newName) => {
      if (entry.kind === "folder") {
        setFolders((previous) => previous.map((f) => (f.id === entry.folder.id ? { ...f, name: newName } : f)));
      } else {
        setFiles((previous) => previous.map((f) => (f.id === entry.file.id ? { ...f, name: newName } : f)));
      }
    },
    onDeleted: (entry) => {
      if (entry.kind === "folder") {
        setFolders((previous) => previous.filter((f) => f.id !== entry.folder.id));
        setTotalFolders((total) => Math.max(0, total - 1));
      } else {
        removeFileFromList(entry.file.id);
      }
    },
    onMovedOrCopied: () => void refresh({ silent: true }),
  });

  function handleViewerDeleted(file: FileSummary) {
    const remaining = files.length - 1;
    removeFileFromList(file.id);
    setViewerIndex((current) => (current === null || remaining <= 0 ? null : Math.min(current, remaining - 1)));
  }

  async function loadMore() {
    try {
      const nextPage = page + 1;
      const contents = await loadPage(nextPage);
      setFolders((previous) => [...previous, ...contents.folders]);
      setFiles((previous) => [...previous, ...contents.files]);
      setPage(nextPage);
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A további elemek betöltése sikertelen.", "error");
    }
  }

  async function handleCreateFolder(name: string) {
    setNewFolderOpen(false);
    try {
      await apiClient.request("/folders", {
        method: "POST",
        body: JSON.stringify({ name, ...(folderId ? { parentId: folderId } : {}) }),
      });
      toast.show(`„${name}” mappa létrehozva`);
      await refresh({ silent: true });
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A mappa létrehozása sikertelen.", "error");
    }
  }

  function handleFileList(fileList: FileList) {
    if (!folderId) {
      toast.show("Fájl csak mappán belül tölthető fel — előbb nyiss meg vagy hozz létre egy mappát.", "info");
      return;
    }
    const targetFolderId = folderId;
    const selectedFiles = Array.from(fileList);
    if (selectedFiles.length === 0) return;

    const jobs = selectedFiles.map((file) => {
      const taskId = `${file.name}-${Date.now()}-${Math.random()}`;
      setUploads((previous) => [...previous, { id: taskId, name: file.name, progress: 0 }]);
      return apiClient
        .uploadFile(targetFolderId, file, (percent) => {
          setUploads((previous) => previous.map((task) => (task.id === taskId ? { ...task, progress: percent } : task)));
        })
        .then(() => {
          setUploads((previous) => previous.filter((task) => task.id !== taskId));
        })
        .catch((err: unknown) => {
          const message = err instanceof ApiError ? err.message : "Feltöltési hiba.";
          setUploads((previous) => previous.map((task) => (task.id === taskId ? { ...task, error: message } : task)));
          throw err;
        });
    });

    // Egy összesítő értesítés a köteg végén — fájlonkénti értesítés egy 50 fájlos feltöltésnél zavaró lenne.
    void Promise.allSettled(jobs).then((results) => {
      const succeeded = results.filter((result) => result.status === "fulfilled").length;
      const failed = results.length - succeeded;
      if (succeeded > 0) toast.show(`${formatCount(succeeded)} fájl feltöltve`);
      if (failed > 0) toast.show(`${formatCount(failed)} fájl feltöltése sikertelen`, "error");
      void refresh({ silent: true });
      // A miniatűr a backendben aszinkron készül el (8. fejezet), ezért egy késleltetett frissítés is kell.
      setTimeout(() => void refresh({ silent: true }), 3000);
    });
  }

  function changeViewMode(mode: ViewMode) {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // A nézet megjegyzése kényelmi funkció; tiltott tároló esetén egyszerűen elmarad.
    }
  }

  function handleBackgroundContextMenu(event: React.MouseEvent) {
    const entries: ContextMenuEntry[] = [
      {
        id: "new-folder",
        label: "Új mappa",
        icon: <FolderPlusIcon className="h-4 w-4" />,
        onSelect: () => setNewFolderOpen(true),
      },
    ];
    if (folderId) {
      entries.push({
        id: "upload",
        label: "Fájlok feltöltése",
        icon: <UploadIcon className="h-4 w-4" />,
        onSelect: () => fileInputRef.current?.click(),
      });
    }
    if (currentFolder) {
      entries.push(
        { id: "separator", separator: true },
        {
          id: "folder-info",
          label: "Mappa információi",
          icon: <InfoIcon className="h-4 w-4" />,
          onSelect: () => actions.showInfo({ kind: "folder", folder: currentFolder }),
        },
      );
    }
    actions.openCustomMenu(event, entries, currentFolder?.name ?? "Fájlok");
  }

  function hasDraggedFiles(event: React.DragEvent) {
    return Array.from(event.dataTransfer.types).includes("Files");
  }

  function toggleSelect(entry: Entry) {
    selection.toggle(entry.kind === "folder" ? entry.folder.id : entry.file.id);
  }

  const selectedEntries: Entry[] = [
    ...folders.filter((f) => selection.isSelected(f.id)).map((folder): Entry => ({ kind: "folder", folder })),
    ...files.filter((f) => selection.isSelected(f.id)).map((file): Entry => ({ kind: "file", file })),
  ];

  /**
   * Húzd-és-dobd áthelyezés (12.3 alfejezet) — ugyanazokat a végpontokat hívja,
   * mint a helyi menü "Áthelyezés ide…" párbeszédablaka és a kijelölési
   * eszköztár, csak a célmappa-választás itt magával a húzással történik.
   */
  async function performDragMove(entries: Entry[], targetFolderId: string | null) {
    const results = await Promise.allSettled(
      entries.map((entry) => {
        const path = entry.kind === "file" ? `/files/${entry.file.id}` : `/folders/${entry.folder.id}`;
        const body = entry.kind === "file" ? { folderId: targetFolderId } : { parentId: targetFolderId };
        return apiClient.request(path, { method: "PATCH", body: JSON.stringify(body) });
      }),
    );
    const succeeded = results.filter((result) => result.status === "fulfilled").length;
    const failed = results.length - succeeded;
    if (succeeded > 0) {
      toast.show(entries.length === 1 ? `Áthelyezve: „${entryName(entries[0])}”` : `${formatCount(succeeded)} elem áthelyezve`);
      selection.clear();
      await refresh({ silent: true });
    }
    if (failed > 0) toast.show(`${formatCount(failed)} elem áthelyezése sikertelen`, "error");
  }

  function isEntryDragging(id: string): boolean {
    return dragPayload?.some((entry) => entryId(entry) === id) ?? false;
  }

  /**
   * A húzás kezdetén a kijelölést húzzuk, ha a húzott elem már ki volt
   * jelölve (és nem csak önmagát) — ugyanaz a viselkedés, mint a Google
   * Drive-ban: egy több elemből álló kijelölés bármelyik tagjának húzása az
   * egész kijelölést mozgatja.
   */
  function handleEntryDragStart(event: React.DragEvent, entry: Entry) {
    const id = entryId(entry);
    setDragPayload(selection.active && selection.isSelected(id) ? selectedEntries : [entry]);
    event.dataTransfer.effectAllowed = "move";
    // Az adat maga a React state-ben él — ez a bejegyzés csak megkülönbözteti egy
    // külső (OS-szintű) fájl-húzástól, amelyet a feltöltési ejtési zóna kezel.
    event.dataTransfer.setData("application/x-benzolak-entry", id);
  }

  function handleTileDragOver(event: React.DragEvent, entry: Entry) {
    if (entry.kind !== "folder" || !dragPayload) return;
    if (dragPayload.some((dragged) => dragged.kind === "folder" && dragged.folder.id === entry.folder.id)) return;
    event.preventDefault();
    setDropTargetId(entry.folder.id);
  }

  function handleTileDragLeave(entry: Entry) {
    if (entry.kind !== "folder") return;
    setDropTargetId((current) => (current === entry.folder.id ? null : current));
  }

  function handleTileDrop(event: React.DragEvent, entry: Entry) {
    if (entry.kind !== "folder" || !dragPayload) return;
    event.preventDefault();
    const entries = dragPayload;
    setDragPayload(null);
    setDropTargetId(null);
    void performDragMove(entries, entry.folder.id);
  }

  function handleDragEnd() {
    setDragPayload(null);
    setDropTargetId(null);
  }

  function handleBreadcrumbDragOver(event: React.DragEvent, targetId: string) {
    if (!dragPayload) return;
    // A gyökér (és minden mappa) csak mappákat fogadhat — fájl sosem élhet mappa nélkül.
    if (targetId === "root" && dragPayload.some((entry) => entry.kind === "file")) return;
    if (dragPayload.some((entry) => entry.kind === "folder" && entry.folder.id === targetId)) return;
    event.preventDefault();
    setDropTargetId(targetId);
  }

  function handleBreadcrumbDrop(event: React.DragEvent, targetId: string) {
    if (!dragPayload) return;
    event.preventDefault();
    const entries = dragPayload;
    setDragPayload(null);
    setDropTargetId(null);
    void performDragMove(entries, targetId === "root" ? null : targetId);
  }

  function handleBulkDeleted(deletedIds: Set<string>) {
    setFolders((previous) => previous.filter((f) => !deletedIds.has(f.id)));
    setFiles((previous) => previous.filter((f) => !deletedIds.has(f.id)));
    setTotalFolders((total) => Math.max(0, total - folders.filter((f) => deletedIds.has(f.id)).length));
    setTotalFiles((total) => Math.max(0, total - files.filter((f) => deletedIds.has(f.id)).length));
    selection.clear();
  }

  const summary = folderId
    ? `${formatCount(totalFolders)} mappa · ${formatCount(totalFiles)} fájl`
    : `${formatCount(totalFolders)} mappa`;
  const isEmpty = !loading && !loadError && folders.length === 0 && files.length === 0;

  const tileProps = {
    viewMode,
    onOpen: openEntry,
    onToggleSelect: toggleSelect,
    selectionActive: selection.active,
    onContextMenu: actions.openMenu,
    onMenuButton: actions.openMenuFromButton,
    onKeyDown: actions.handleKeyDown,
    onDragStart: handleEntryDragStart,
    onDragEnd: handleDragEnd,
    onDragOverTarget: handleTileDragOver,
    onDragLeaveTarget: handleTileDragLeave,
    onDropTarget: handleTileDrop,
  };

  return (
    <div
      className="relative flex flex-1 flex-col"
      onContextMenu={handleBackgroundContextMenu}
      onDragEnter={(event) => {
        if (!folderId || !hasDraggedFiles(event)) return;
        event.preventDefault();
        setDragDepth((depth) => depth + 1);
      }}
      onDragOver={(event) => {
        if (folderId && hasDraggedFiles(event)) event.preventDefault();
      }}
      onDragLeave={(event) => {
        if (!folderId || !hasDraggedFiles(event)) return;
        setDragDepth((depth) => Math.max(0, depth - 1));
      }}
      onDrop={(event) => {
        if (!folderId) return;
        event.preventDefault();
        setDragDepth(0);
        if (event.dataTransfer.files.length > 0) handleFileList(event.dataTransfer.files);
      }}
    >
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            {folderId && (
              <nav aria-label="Útvonal" className="-ml-1 flex flex-wrap items-center gap-0.5 text-[13px] text-muted">
                <Link
                  href="/"
                  data-drop-target={dropTargetId === "root" || undefined}
                  onDragOver={(event) => handleBreadcrumbDragOver(event, "root")}
                  onDragLeave={() => setDropTargetId((current) => (current === "root" ? null : current))}
                  onDrop={(event) => handleBreadcrumbDrop(event, "root")}
                  className="rounded px-1 py-0.5 transition-colors hover:bg-surface-hover hover:text-foreground data-[drop-target]:bg-accent-soft data-[drop-target]:text-accent data-[drop-target]:ring-2 data-[drop-target]:ring-accent"
                >
                  Fájlok
                </Link>
                {breadcrumb.slice(0, -1).map((crumb) => (
                  <span key={crumb.id} className="flex items-center gap-0.5">
                    <ChevronRightIcon className="h-3.5 w-3.5 opacity-60" />
                    <Link
                      href={`/folders/${crumb.id}`}
                      data-drop-target={dropTargetId === crumb.id || undefined}
                      onDragOver={(event) => handleBreadcrumbDragOver(event, crumb.id)}
                      onDragLeave={() => setDropTargetId((current) => (current === crumb.id ? null : current))}
                      onDrop={(event) => handleBreadcrumbDrop(event, crumb.id)}
                      className="max-w-[12rem] truncate rounded px-1 py-0.5 transition-colors hover:bg-surface-hover hover:text-foreground data-[drop-target]:bg-accent-soft data-[drop-target]:text-accent data-[drop-target]:ring-2 data-[drop-target]:ring-accent"
                    >
                      {crumb.name}
                    </Link>
                  </span>
                ))}
              </nav>
            )}
            <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight">
              {folderId ? (currentFolder?.name ?? " ") : "Fájlok"}
            </h1>
            <p className="mt-1 h-5 text-sm text-muted">{loading ? "" : summary}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FileSearchBox />
            {currentFolder && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Mappa információi"
                title="Mappa információi"
                onClick={() => actions.showInfo({ kind: "folder", folder: currentFolder })}
              >
                <InfoIcon className="h-[18px] w-[18px]" />
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => setNewFolderOpen(true)}>
              <FolderPlusIcon className="h-4 w-4" />
              Új mappa
            </Button>
            {folderId && (
              <Button variant="primary" size="sm" onClick={() => fileInputRef.current?.click()}>
                <UploadIcon className="h-4 w-4" />
                Feltöltés
              </Button>
            )}
            <div className="relative">
              <Button variant="secondary" size="sm" onClick={() => setSortMenuOpen((open) => !open)} aria-haspopup="menu" aria-expanded={sortMenuOpen}>
                <ArrowsUpDownIcon className="h-4 w-4" />
                Rendezés
              </Button>
              {sortMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+4px)] z-20 w-48 overflow-hidden rounded-lg border border-line bg-surface py-1 shadow-elevated animate-pop-in"
                  onMouseLeave={() => setSortMenuOpen(false)}
                >
                  {SORT_OPTIONS.map((option) => (
                    <button
                      key={`${option.sortBy}-${option.sortDir}`}
                      type="button"
                      role="menuitemradio"
                      aria-checked={sort.sortBy === option.sortBy && sort.sortDir === option.sortDir}
                      onClick={() => {
                        setSort({ sortBy: option.sortBy, sortDir: option.sortDir });
                        setSortMenuOpen(false);
                      }}
                      className={`block w-full px-3 py-1.5 text-left text-sm transition-colors hover:bg-surface-hover ${
                        sort.sortBy === option.sortBy && sort.sortDir === option.sortDir ? "font-medium text-accent" : ""
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div role="group" aria-label="Nézet" className="flex rounded-lg border border-line bg-surface p-0.5">
              <ViewToggleButton label="Rácsnézet" active={viewMode === "grid"} onClick={() => changeViewMode("grid")}>
                <GridIcon className="h-4 w-4" />
              </ViewToggleButton>
              <ViewToggleButton label="Listanézet" active={viewMode === "list"} onClick={() => changeViewMode("list")}>
                <ListIcon className="h-4 w-4" />
              </ViewToggleButton>
            </div>
          </div>
        </header>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          data-testid="upload-input"
          onChange={(event) => {
            if (event.target.files) handleFileList(event.target.files);
            event.target.value = "";
          }}
        />

        {uploads.length > 0 && (
          <div className="mb-6 space-y-3 rounded-xl border border-line bg-surface p-4">
            <p className="text-sm font-medium">Feltöltés</p>
            {uploads.map((task) => (
              <div key={task.id} className="text-xs">
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <span className="truncate">{task.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className={task.error ? "text-danger" : "tabular-nums text-muted"}>
                      {task.error ?? `${task.progress}%`}
                    </span>
                    {task.error && (
                      <button
                        type="button"
                        aria-label="Hibajelzés elrejtése"
                        onClick={() => setUploads((previous) => previous.filter((t) => t.id !== task.id))}
                        className="rounded p-0.5 text-muted hover:text-foreground"
                      >
                        <CloseIcon className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-hover">
                  <div
                    className={`h-full rounded-full transition-[width] duration-200 ${task.error ? "bg-danger" : "bg-accent"}`}
                    style={{ width: `${task.error ? 100 : task.progress}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {selection.active && (
          <SelectionBar
            entries={selectedEntries}
            onClear={selection.clear}
            onDeleted={handleBulkDeleted}
            onMoved={() => void refresh({ silent: true })}
          />
        )}

        {loading ? (
          <LoadingGrid />
        ) : loadError ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-line bg-surface px-6 py-16 text-center">
            <p className="text-sm text-danger">{loadError}</p>
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => void refresh()}>
              Újrapróbálás
            </Button>
          </div>
        ) : isEmpty ? (
          <EmptyState
            inFolder={folderId !== null}
            onPrimary={() => (folderId ? fileInputRef.current?.click() : setNewFolderOpen(true))}
          />
        ) : viewMode === "grid" ? (
          <div className="space-y-8">
            {folders.length > 0 && (
              <section>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">Mappák</h2>
                <div className={FOLDER_GRID}>
                  {folders.map((folder) => (
                    <EntryTile
                      key={folder.id}
                      entry={{ kind: "folder", folder }}
                      highlighted={actions.menuEntryId === folder.id}
                      selected={selection.isSelected(folder.id)}
                      isDragging={isEntryDragging(folder.id)}
                      isDropTarget={dropTargetId === folder.id}
                      {...tileProps}
                    />
                  ))}
                </div>
              </section>
            )}
            {files.length > 0 && (
              <section>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">Fájlok</h2>
                <div className={FILE_GRID}>
                  {files.map((file) => (
                    <EntryTile
                      key={file.id}
                      entry={{ kind: "file", file }}
                      highlighted={actions.menuEntryId === file.id}
                      selected={selection.isSelected(file.id)}
                      isDragging={isEntryDragging(file.id)}
                      {...tileProps}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="hidden grid-cols-[auto_minmax(0,1fr)_6.5rem_9rem_2rem] gap-3 border-b border-line bg-surface-muted/60 px-3 py-2 text-xs font-medium text-muted sm:grid">
              <span />
              <span>Név</span>
              <span className="text-right">Méret</span>
              <span>Létrehozva</span>
              <span />
            </div>
            {folders.map((folder) => (
              <EntryTile
                key={folder.id}
                entry={{ kind: "folder", folder }}
                highlighted={actions.menuEntryId === folder.id}
                selected={selection.isSelected(folder.id)}
                isDragging={isEntryDragging(folder.id)}
                isDropTarget={dropTargetId === folder.id}
                {...tileProps}
              />
            ))}
            {files.map((file) => (
              <EntryTile
                key={file.id}
                entry={{ kind: "file", file }}
                highlighted={actions.menuEntryId === file.id}
                selected={selection.isSelected(file.id)}
                isDragging={isEntryDragging(file.id)}
                {...tileProps}
              />
            ))}
          </div>
        )}

        {hasMore && !loading && (
          <div className="mt-6 flex justify-center">
            <Button variant="secondary" onClick={() => void loadMore()}>
              Több betöltése
            </Button>
          </div>
        )}
      </div>

      {dragDepth > 0 && (
        <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/80 backdrop-blur-sm animate-fade-in">
          <div className="text-center">
            <UploadIcon className="mx-auto mb-3 h-8 w-8 text-accent" />
            <p className="text-sm font-medium text-accent">Engedd el a fájlokat a feltöltéshez</p>
          </div>
        </div>
      )}

      {viewerIndex !== null && files[viewerIndex] && (
        <MediaViewer
          files={files}
          index={viewerIndex}
          onIndexChange={setViewerIndex}
          onClose={() => setViewerIndex(null)}
          onDeleted={handleViewerDeleted}
        />
      )}

      {newFolderOpen && (
        <PromptDialog
          title="Új mappa"
          label="Mappa neve"
          confirmLabel="Létrehozás"
          onSubmit={(name) => void handleCreateFolder(name)}
          onClose={() => setNewFolderOpen(false)}
        />
      )}

      {actions.elements}
    </div>
  );
}

function ViewToggleButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={`flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
        active ? "bg-surface-hover text-foreground" : "text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function EmptyState({ inFolder, onPrimary }: { inFolder: boolean; onPrimary: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
        {inFolder ? <UploadIcon className="h-6 w-6" /> : <FolderPlusIcon className="h-6 w-6" />}
      </span>
      <h2 className="text-base font-semibold">{inFolder ? "Ez a mappa még üres" : "Még nincsenek mappáid"}</h2>
      <p className="mt-1 max-w-sm text-sm text-muted">
        {inFolder
          ? "Húzd ide a fájlokat, vagy válaszd ki őket a gépedről."
          : "A fájlok mappákba rendezve tárolódnak. Hozd létre az első mappádat."}
      </p>
      <Button variant="primary" className="mt-5" onClick={onPrimary}>
        {inFolder ? <UploadIcon className="h-4 w-4" /> : <FolderPlusIcon className="h-4 w-4" />}
        {inFolder ? "Fájlok kiválasztása" : "Új mappa"}
      </Button>
    </div>
  );
}

function LoadingGrid() {
  return (
    <div role="status" aria-label="Betöltés">
      <div className={FILE_GRID} aria-hidden="true">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="aspect-[4/3] animate-pulse bg-surface-hover" />
            <div className="space-y-2 p-3">
              <div className="h-3 w-3/4 animate-pulse rounded bg-surface-hover" />
              <div className="h-2.5 w-1/2 animate-pulse rounded bg-surface-hover" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
