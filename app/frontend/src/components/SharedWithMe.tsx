"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatBytes, folderIconColorClass, isVideo, type SharedFile, type SharedWithMe as SharedWithMeData } from "@/lib/types";
import { FilePreview } from "./FilePreview";
import { MediaViewer } from "./MediaViewer";
import { FolderIcon, PlayIcon, UsersIcon } from "./icons";

const ACCESS_LABEL: Record<string, string> = { VIEW: "Megtekintő", EDIT: "Szerkesztő" };

/**
 * "Megosztva velem" nézet (FR-5, 12.2 alfejezet).
 *
 * Kizárólag a *közvetlenül* megosztott mappákat és fájlokat sorolja fel — egy
 * megosztott mappa tartalma nem itt, hanem a megnyitása után, a megszokott
 * fájlböngészőben (`/folders/:id`) jelenik meg, mert a jogosultság-öröklés
 * (12.1 alfejezet) miatt az a nézet a mappán belül is helyesen működik,
 * ugyanazokkal a műveletekkel, amelyekhez a felhasználónak joga van.
 */
export function SharedWithMe() {
  const [data, setData] = useState<SharedWithMeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewingFile, setViewingFile] = useState<SharedFile | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .request<SharedWithMeData>("/shared-with-me")
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "A betöltés sikertelen.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isEmpty = data && data.folders.length === 0 && data.files.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Megosztva velem</h1>
        <p className="mt-1 text-sm text-muted">Más felhasználók által veled megosztott mappák és fájlok.</p>
      </header>

      {error && <p className="mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      {!data && !error ? (
        <p className="text-sm text-muted">Betöltés…</p>
      ) : isEmpty ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <UsersIcon className="h-6 w-6" />
          </span>
          <h2 className="text-base font-semibold">Még semmit sem osztottak meg veled</h2>
          <p className="mt-1 max-w-sm text-sm text-muted">
            Ha valaki megoszt veled egy mappát vagy fájlt, itt fog megjelenni.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {data && data.folders.length > 0 && (
            <section>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">Mappák</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {data.folders.map((folder) => (
                  <Link
                    key={folder.id}
                    href={`/folders/${folder.id}`}
                    className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 transition-[border-color,box-shadow] duration-150 hover:border-accent/35 hover:shadow-elevated"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400/10">
                      <FolderIcon className={`h-5 w-5 ${folderIconColorClass(folder.color)}`} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{folder.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {folder.ownerUsername} · {ACCESS_LABEL[folder.accessLevel]}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {data && data.files.length > 0 && (
            <section>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">Fájlok</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
                {data.files.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => setViewingFile(file)}
                    className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface text-left transition-[border-color,box-shadow] duration-150 hover:border-accent/35 hover:shadow-elevated"
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
                      <FilePreview
                        file={file}
                        className="h-full w-full transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                        iconClassName="h-10 w-10"
                      />
                      {isVideo(file.mimeType) && (
                        <span className="pointer-events-none absolute bottom-2 left-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur">
                          <PlayIcon className="h-3 w-3 translate-x-px" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 px-3 py-2.5">
                      <p className="truncate text-[13px] font-medium">{file.name}</p>
                      <p className="mt-0.5 truncate text-xs text-muted">
                        {formatBytes(file.sizeBytes)} · {file.ownerUsername} · {ACCESS_LABEL[file.accessLevel]}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {viewingFile && (
        <MediaViewer files={[viewingFile]} index={0} onClose={() => setViewingFile(null)} />
      )}
    </div>
  );
}
