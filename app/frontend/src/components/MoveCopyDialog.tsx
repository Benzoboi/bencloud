"use client";

import { useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import type { FolderSummary } from "@/lib/types";
import { FolderPicker } from "./FolderPicker";
import { DialogShell } from "./ui/Dialog";
import { Button } from "./ui/Button";
import { CopyIcon, FolderInputIcon } from "./icons";

interface MoveCopyDialogProps {
  mode: "move" | "copy";
  entry: { kind: "file" | "folder"; id: string; name: string };
  onClose: () => void;
  onDone: () => void;
}

const LABELS = {
  move: { title: "Áthelyezés", confirm: "Áthelyezés ide", icon: FolderInputIcon },
  copy: { title: "Másolás", confirm: "Másolás ide", icon: CopyIcon },
};

/**
 * Áthelyezés és másolás célmappa-választója (12.5 alfejezet) — a médiakönyvtár
 * kijelöléséhez (10.7 alfejezet) már elkészült `FolderPicker`-t használja újra,
 * hogy a mappaválasztás felülete egységes maradjon az alkalmazásban.
 */
export function MoveCopyDialog({ mode, entry, onClose, onDone }: MoveCopyDialogProps) {
  const [target, setTarget] = useState<FolderSummary | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const labels = LABELS[mode];
  const Icon = labels.icon;

  async function submit() {
    // Fájl sosem élhet mappa nélkül (8. fejezet) — a gyökérbe helyezés csak mappáknál
    // értelmes (`target === null` ott a gyökeret jelenti).
    if (entry.kind === "file" && !target) {
      setError("Válassz cél mappát.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const body = entry.kind === "file" ? { folderId: target?.id } : { parentId: target?.id ?? null };
      const path =
        mode === "move"
          ? entry.kind === "file"
            ? `/files/${entry.id}`
            : `/folders/${entry.id}`
          : `${entry.kind === "file" ? "/files" : "/folders"}/${entry.id}/copy`;
      await apiClient.request(path, {
        method: mode === "move" ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A művelet sikertelen.");
      setSubmitting(false);
    }
  }

  return (
    <DialogShell
      title={`„${entry.name}” ${labels.title.toLowerCase()}e`}
      icon={
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Icon className="h-5 w-5" />
        </span>
      }
      onClose={onClose}
    >
      <FolderPicker value={target?.id ?? null} onChange={setTarget} />

      {error && <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={submitting}>
          Mégse
        </Button>
        <Button variant="primary" onClick={() => void submit()} disabled={submitting}>
          {submitting ? "Folyamatban…" : labels.confirm}
        </Button>
      </div>
    </DialogShell>
  );
}
