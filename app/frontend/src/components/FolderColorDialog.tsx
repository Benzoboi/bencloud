"use client";

import { useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import { FOLDER_COLORS, type FolderColor } from "@/lib/types";
import { DialogShell } from "./ui/Dialog";
import { CheckIcon, FolderIcon, PaletteIcon } from "./icons";
import { useToast } from "./ui/Toast";

interface FolderColorDialogProps {
  folder: { id: string; name: string; color: FolderColor | null };
  onClose: () => void;
  onChanged: (color: FolderColor | null) => void;
}

/** Mappaszín-választó (12.6 alfejezet): rögzített, nyolc árnyalatú paletta — nem szabad hex-érték, egyszerű választék. */
export function FolderColorDialog({ folder, onClose, onChanged }: FolderColorDialogProps) {
  const toast = useToast();
  const [saving, setSaving] = useState<FolderColor | null | "pending">(null);

  async function apply(color: FolderColor | null) {
    setSaving(color ?? "pending");
    try {
      await apiClient.request(`/folders/${folder.id}`, { method: "PATCH", body: JSON.stringify({ color }) });
      onChanged(color);
      onClose();
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A szín beállítása sikertelen.", "error");
      setSaving(null);
    }
  }

  return (
    <DialogShell
      title="Mappaszín"
      description={<>„{folder.name}” mappa jelölőszíne.</>}
      icon={
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <PaletteIcon className="h-5 w-5" />
        </span>
      }
      onClose={onClose}
    >
      <div className="grid grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => void apply(null)}
          disabled={saving !== null}
          aria-label="Nincs szín"
          title="Nincs szín"
          className="flex flex-col items-center gap-1.5"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-dashed border-line text-muted transition-transform hover:scale-105 disabled:opacity-50">
            <FolderIcon className="h-5 w-5" />
          </span>
          {folder.color === null && <CheckIcon className="h-3.5 w-3.5 text-accent" />}
        </button>
        {FOLDER_COLORS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => void apply(option.value)}
            disabled={saving !== null}
            aria-label={option.label}
            title={option.label}
            className="flex flex-col items-center gap-1.5"
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-full text-white transition-transform hover:scale-105 disabled:opacity-50 ${option.swatch}`}
            >
              <FolderIcon className="h-5 w-5" />
            </span>
            {folder.color === option.value && <CheckIcon className="h-3.5 w-3.5 text-accent" />}
          </button>
        ))}
      </div>
    </DialogShell>
  );
}
