"use client";

import { useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import type { FolderSummary, MediaKind, MediaLibrary } from "@/lib/types";
import { FolderPicker } from "./FolderPicker";

interface LibrarySetupPanelProps {
  kind: MediaKind;
  /** A már létező könyvtárak — a panel egyszerre szolgál létrehozásra és kezelésre. */
  libraries: MediaLibrary[];
  onCreated: (library: MediaLibrary) => void;
  onRemoved: (libraryId: string) => void;
  metadataAvailable: boolean;
}

const LABELS: Record<MediaKind, { noun: string; hint: string }> = {
  MOVIE: {
    noun: "filmkönyvtár",
    hint: "Válaszd ki azt a mappát, amelyben a filmjeid vannak. A szkennelés az almappákra is kiterjed.",
  },
  SERIES: {
    noun: "sorozatkönyvtár",
    hint: "Válaszd ki a sorozatok mappáját. Az epizódokat a fájlnév alapján ismerjük fel (pl. S01E02).",
  },
};

/**
 * A médiakönyvtár létrehozása és kezelése (10.7 alfejezet).
 *
 * Ez az onboarding-felület: amíg a felhasználónak nincs kijelölt könyvtára, a
 * Filmek/Sorozatok oldal ezt mutatja a poszterrács helyett.
 */
export function LibrarySetupPanel({
  kind,
  libraries,
  onCreated,
  onRemoved,
  metadataAvailable,
}: LibrarySetupPanelProps) {
  const [folder, setFolder] = useState<FolderSummary | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const labels = LABELS[kind];

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!folder) {
      setError("Előbb válassz ki egy mappát.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await apiClient.request<MediaLibrary>("/libraries", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim() || folder.name,
          kind,
          folderId: folder.id,
        }),
      });
      setName("");
      setFolder(null);
      onCreated(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A könyvtár létrehozása sikertelen.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(library: MediaLibrary) {
    setError(null);
    try {
      await apiClient.request(`/libraries/${library.id}`, { method: "DELETE" });
      onRemoved(library.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A könyvtár törlése sikertelen.");
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl p-6 text-zinc-100">
      <h2 className="mb-1 text-lg font-semibold">
        {libraries.length === 0 ? `${capitalize(labels.noun)} beállítása` : `${capitalize(labels.noun)}ak`}
      </h2>
      <p className="mb-4 text-sm text-zinc-400">{labels.hint}</p>

      {!metadataAvailable && (
        <p className="mb-4 rounded-md border border-amber-800 bg-amber-950/60 px-3 py-2 text-sm text-amber-200">
          A külső metaadat-szolgáltatás nincs beállítva (hiányzó OMDb API-kulcs), ezért a
          borítók és leírások nem töltődnek le. A könyvtár ettől még használható: a
          címeket a fájlnevekből ismerjük fel.
        </p>
      )}

      {libraries.length > 0 && (
        <ul className="mb-6 space-y-2">
          {libraries.map((library) => (
            <li
              key={library.id}
              className="flex items-center justify-between rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{library.name}</p>
                <p className="truncate text-xs text-zinc-400">
                  {library.folderName ?? "ismeretlen mappa"} · {library.titleCount} tétel
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRemove(library)}
                className="ml-3 shrink-0 rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Eltávolítás
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleCreate} className="space-y-3">
        <FolderPicker value={folder?.id ?? null} onChange={setFolder} />

        <div>
          <label htmlFor="library-name" className="mb-1 block text-xs text-zinc-400">
            A könyvtár neve (üresen hagyva a mappa nevét használjuk)
          </label>
          <input
            id="library-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={folder?.name ?? ""}
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600"
          />
        </div>

        {error && (
          <p className="rounded-md bg-red-950 px-3 py-2 text-sm text-red-300">{error}</p>
        )}

        <button
          type="submit"
          disabled={saving || !folder}
          className="w-full rounded-md bg-white px-4 py-2 text-sm font-semibold text-zinc-900 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? "Létrehozás…" : `${capitalize(labels.noun)} létrehozása`}
        </button>
      </form>
    </div>
  );
}

/**
 * Az `Intl`-alapú nagybetűsítés helyett elég a first-char csere: a címkék
 * ismert, magyar nyelvű szótári szavak.
 */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
