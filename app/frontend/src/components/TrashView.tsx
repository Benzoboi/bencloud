"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatBytes, folderIconColorClass, type FileSummary, type FolderSummary, type TrashContents } from "@/lib/types";
import { FilePreview } from "./FilePreview";
import { FolderIcon, RestoreIcon, TrashIcon } from "./icons";
import { Button } from "./ui/Button";
import { ConfirmDialog } from "./ui/Dialog";
import { useToast } from "./ui/Toast";

type TrashEntry = { kind: "folder"; folder: FolderSummary } | { kind: "file"; file: FileSummary };

function entryName(entry: TrashEntry): string {
  return entry.kind === "folder" ? entry.folder.name : entry.file.name;
}

function entryPath(entry: TrashEntry): string {
  return entry.kind === "folder" ? `/folders/${entry.folder.id}` : `/files/${entry.file.id}`;
}

/**
 * Lomtár nézet (12.4 alfejezet).
 *
 * Csak a kifejezetten törölt legfelső elemeket listázza — egy törölt mappa
 * belseje nem jelenik meg külön sorokként, mert a visszaállítás a teljes
 * tartalmat egyben visszahozza (`GET /trash`, backend 12.4 alfejezet).
 */
export function TrashView() {
  const toast = useToast();
  const [data, setData] = useState<TrashContents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<TrashEntry | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [emptying, setEmptying] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await apiClient.request<TrashContents>("/trash"));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A lomtár betöltése sikertelen.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  function removeFromState(entry: TrashEntry) {
    setData((current) => {
      if (!current) return current;
      return entry.kind === "folder"
        ? { ...current, folders: current.folders.filter((f) => f.id !== entry.folder.id) }
        : { ...current, files: current.files.filter((f) => f.id !== entry.file.id) };
    });
  }

  async function restore(entry: TrashEntry) {
    setBusyId(entryPath(entry));
    try {
      await apiClient.request(`${entryPath(entry)}/restore`, { method: "POST" });
      toast.show(`„${entryName(entry)}” visszaállítva`);
      removeFromState(entry);
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A visszaállítás sikertelen.", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function purge(entry: TrashEntry) {
    setBusyId(entryPath(entry));
    try {
      await apiClient.request(`${entryPath(entry)}/permanent`, { method: "DELETE" });
      toast.show(`„${entryName(entry)}” véglegesen törölve`);
      setConfirmTarget(null);
      removeFromState(entry);
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A végleges törlés sikertelen.", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function emptyTrash() {
    setEmptying(true);
    try {
      await apiClient.request("/trash", { method: "DELETE" });
      toast.show("A lomtár kiürítve");
      setConfirmEmpty(false);
      await load();
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A lomtár ürítése sikertelen.", "error");
    } finally {
      setEmptying(false);
    }
  }

  const isEmpty = data && data.folders.length === 0 && data.files.length === 0;
  const entries: TrashEntry[] = data
    ? [
        ...data.folders.map((folder): TrashEntry => ({ kind: "folder", folder })),
        ...data.files.map((file): TrashEntry => ({ kind: "file", file })),
      ]
    : [];

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Lomtár</h1>
          <p className="mt-1 text-sm text-muted">
            A törölt elemek itt maradnak, amíg vissza nem állítod vagy végleg nem törlöd őket.
          </p>
        </div>
        {!isEmpty && (
          <Button variant="danger" size="sm" onClick={() => setConfirmEmpty(true)}>
            <TrashIcon className="h-4 w-4" />
            Lomtár ürítése
          </Button>
        )}
      </header>

      {error && <p className="mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      {!data && !error ? (
        <p className="text-sm text-muted">Betöltés…</p>
      ) : isEmpty ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <TrashIcon className="h-6 w-6" />
          </span>
          <h2 className="text-base font-semibold">A lomtár üres</h2>
          <p className="mt-1 max-w-sm text-sm text-muted">A törölt fájlok és mappák itt jelennek meg.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          {entries.map((entry) => {
            const busy = busyId === entryPath(entry);
            return (
              <div
                key={entryPath(entry)}
                className="flex items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0"
              >
                {entry.kind === "folder" ? (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400/10">
                    <FolderIcon className={`h-5 w-5 ${folderIconColorClass(entry.folder.color)}`} />
                  </span>
                ) : (
                  <FilePreview file={entry.file} className="h-9 w-9 shrink-0 rounded-lg" iconClassName="h-4 w-4" showBadge={false} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{entryName(entry)}</p>
                  {entry.kind === "file" && (
                    <p className="truncate text-xs text-muted">{formatBytes(entry.file.sizeBytes)}</p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void restore(entry)}
                  title="Visszaállítás"
                >
                  <RestoreIcon className="h-4 w-4" />
                  Visszaállítás
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={busy}
                  onClick={() => setConfirmTarget(entry)}
                  aria-label={`Végleges törlés: ${entryName(entry)}`}
                  title="Végleges törlés"
                  className="text-danger hover:bg-danger-soft"
                >
                  <TrashIcon className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {confirmTarget && (
        <ConfirmDialog
          title="Végleges törlés"
          message={
            <>
              <strong className="font-medium text-foreground">„{entryName(confirmTarget)}”</strong> véglegesen
              törlődik a lomtárból. Ez a művelet nem vonható vissza.
            </>
          }
          confirmLabel="Végleges törlés"
          busyLabel="Törlés…"
          busy={busyId === entryPath(confirmTarget)}
          onConfirm={() => void purge(confirmTarget)}
          onClose={() => setConfirmTarget(null)}
        />
      )}

      {confirmEmpty && (
        <ConfirmDialog
          title="Lomtár ürítése"
          message="A lomtár összes eleme véglegesen törlődik. Ez a művelet nem vonható vissza."
          confirmLabel="Lomtár ürítése"
          busyLabel="Ürítés…"
          busy={emptying}
          onConfirm={() => void emptyTrash()}
          onClose={() => setConfirmEmpty(false)}
        />
      )}
    </div>
  );
}
