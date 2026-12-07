"use client";

import { useState } from "react";
import { apiClient } from "@/lib/api-client";
import { formatCount } from "@/lib/format";
import type { FolderSummary } from "@/lib/types";
import { downloadFile, entryId, entryName, type Entry } from "./files/useEntryActions";
import { FolderPicker } from "./FolderPicker";
import { CloseIcon, DownloadIcon, FolderInputIcon, TrashIcon } from "./icons";
import { Button } from "./ui/Button";
import { ConfirmDialog, DialogShell } from "./ui/Dialog";
import { useToast } from "./ui/Toast";

interface SelectionBarProps {
  entries: Entry[];
  onClear: () => void;
  /** A sikeresen törölt (lomtárba helyezett) elemek azonosítóit adja át, hogy a hívó eltávolíthassa őket a listából. */
  onDeleted: (deletedIds: Set<string>) => void;
  /** Sikeres áthelyezés után — a hívó ilyenkor a legegyszerűbb, ha újratölti a listát. */
  onMoved: () => void;
}

const DOWNLOAD_STAGGER_MS = 200;

/**
 * Tömeges műveletek eszköztára (12.3 alfejezet) — letöltés, áthelyezés,
 * lomtárba helyezés több kijelölt elemre egyszerre. Minden művelet a már
 * meglévő, egyesével hívott végpontokra épül (nincs dedikált "bulk" API): a
 * kliens `Promise.allSettled`-del indítja el őket egyszerre, majd egyetlen
 * összesítő visszajelzést ad — ugyanaz a minta, mint a többfájlos feltöltésnél
 * (11.5 alfejezet).
 */
export function SelectionBar({ entries, onClear, onDeleted, onMoved }: SelectionBarProps) {
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [moveTarget, setMoveTarget] = useState<FolderSummary | null>(null);
  const [movePickerOpen, setMovePickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  function download() {
    const files = entries.filter((entry): entry is Extract<Entry, { kind: "file" }> => entry.kind === "file");
    if (files.length === 0) {
      toast.show("Mappák tömeges letöltése nem támogatott — nyisd meg őket egyenként.", "info");
      return;
    }
    files.forEach((entry, index) => {
      setTimeout(() => downloadFile(entry.file), index * DOWNLOAD_STAGGER_MS);
    });
  }

  async function move() {
    setBusy(true);
    const results = await Promise.allSettled(
      entries.map((entry) => {
        const path = entry.kind === "file" ? `/files/${entry.file.id}` : `/folders/${entry.folder.id}`;
        const body = entry.kind === "file" ? { folderId: moveTarget?.id } : { parentId: moveTarget?.id ?? null };
        return apiClient.request(path, { method: "PATCH", body: JSON.stringify(body) });
      }),
    );
    const succeeded = results.filter((result) => result.status === "fulfilled").length;
    const failed = results.length - succeeded;
    if (succeeded > 0) toast.show(`${formatCount(succeeded)} elem áthelyezve`);
    if (failed > 0) toast.show(`${formatCount(failed)} elem áthelyezése sikertelen`, "error");
    setBusy(false);
    setMovePickerOpen(false);
    onClear();
    onMoved();
  }

  async function remove() {
    setBusy(true);
    const results = await Promise.allSettled(
      entries.map(async (entry) => {
        const path = entry.kind === "file" ? `/files/${entry.file.id}` : `/folders/${entry.folder.id}`;
        await apiClient.request(path, { method: "DELETE" });
        return entryId(entry);
      }),
    );
    const deletedIds = new Set(
      results.filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled").map((r) => r.value),
    );
    const failed = results.length - deletedIds.size;
    if (deletedIds.size > 0) toast.show(`${formatCount(deletedIds.size)} elem a lomtárba került`);
    if (failed > 0) toast.show(`${formatCount(failed)} elem törlése sikertelen`, "error");
    setBusy(false);
    setConfirmDelete(false);
    onDeleted(deletedIds);
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-accent/30 bg-accent-soft px-4 py-2.5">
        <Button variant="ghost" size="icon-sm" onClick={onClear} aria-label="Kijelölés megszüntetése">
          <CloseIcon className="h-4 w-4" />
        </Button>
        <span className="text-sm font-medium text-accent">{formatCount(entries.length)} kiválasztva</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={download}>
            <DownloadIcon className="h-4 w-4" />
            Letöltés
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setMovePickerOpen(true)}>
            <FolderInputIcon className="h-4 w-4" />
            Áthelyezés
          </Button>
          <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>
            <TrashIcon className="h-4 w-4" />
            Törlés
          </Button>
        </div>
      </div>

      {movePickerOpen && (
        <DialogShell title={`${formatCount(entries.length)} elem áthelyezése`} onClose={() => setMovePickerOpen(false)}>
          <FolderPicker value={moveTarget?.id ?? null} onChange={setMoveTarget} />
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMovePickerOpen(false)} disabled={busy}>
              Mégse
            </Button>
            <Button variant="primary" onClick={() => void move()} disabled={busy}>
              {busy ? "Áthelyezés…" : "Áthelyezés ide"}
            </Button>
          </div>
        </DialogShell>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Kijelölt elemek törlése"
          message={
            <>
              <strong className="font-medium text-foreground">{formatCount(entries.length)} elem</strong> (
              {entries.map(entryName).slice(0, 3).join(", ")}
              {entries.length > 3 ? "…" : ""}) a lomtárba kerül.
            </>
          }
          confirmLabel="Lomtárba helyezés"
          busyLabel="Törlés…"
          busy={busy}
          onConfirm={() => void remove()}
          onClose={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}
