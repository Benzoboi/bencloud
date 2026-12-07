"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import {
  formatBitRate,
  formatCount,
  formatDateTime,
  formatDuration,
  formatExactBytes,
  formatFrameRate,
  formatMegapixels,
  formatNaiveDateTime,
  formatResolution,
  wasModifiedAfterUpload,
} from "@/lib/format";
import {
  formatBytes,
  type FileDetails,
  type FileSummary,
  type FolderDetails,
  type FolderPathSegment,
  type FolderSummary,
  type PhotoInfo,
} from "@/lib/types";
import { FilePreview } from "./FilePreview";
import { ChevronRightIcon, CloseIcon, FolderIcon } from "./icons";

export type InfoTarget = { kind: "file"; file: FileSummary } | { kind: "folder"; folder: FolderSummary };

type LoadedDetails = { kind: "file"; data: FileDetails } | { kind: "folder"; data: FolderDetails };

interface LoadState {
  id: string;
  details: LoadedDetails | null;
  error: string | null;
}

interface InfoPanelProps {
  target: InfoTarget;
  onClose: () => void;
  /** `true`: a nézegetőbe ágyazott oszlop; `false`: jobb oldalról beúszó, önálló panel. */
  embedded?: boolean;
}

/** Megapixelt csak "valódi" fotónál érdemes kiírni; egy ikon-méretű képnél félrevezető. */
const MIN_MEGAPIXELS_TO_SHOW = 0.1;

/**
 * Fájl- és mappainformációs panel (11.3 alfejezet).
 *
 * A lista-végpontok csak a megjelenítéshez szükséges minimumot adják (név,
 * méret, miniatűr); a részletes adatokat — köztük a fájlból igény szerint
 * kiolvasott technikai és EXIF-adatokat — a panel megnyitásakor egy külön
 * végpontról tölti be.
 */
export function InfoPanel({ target, onClose, embedded = false }: InfoPanelProps) {
  const targetId = target.kind === "file" ? target.file.id : target.folder.id;
  const [state, setState] = useState<LoadState | null>(null);

  useEffect(() => {
    let cancelled = false;
    const path = target.kind === "file" ? `/files/${targetId}/details` : `/folders/${targetId}/details`;
    apiClient
      .request<FileDetails | FolderDetails>(path)
      .then((data) => {
        if (cancelled) return;
        const details: LoadedDetails =
          target.kind === "file" ? { kind: "file", data: data as FileDetails } : { kind: "folder", data: data as FolderDetails };
        setState({ id: targetId, details, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          id: targetId,
          details: null,
          error: err instanceof ApiError ? err.message : "Az adatok betöltése sikertelen.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [target.kind, targetId]);

  useEffect(() => {
    if (embedded) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [embedded, onClose]);

  // Nézegetőben lapozáskor a célpont változik: az előző elem adatai ne látszódjanak az újénál.
  const current = state?.id === targetId ? state : null;
  const name = target.kind === "file" ? target.file.name : target.folder.name;
  const typeLabel =
    target.kind === "folder" ? "Mappa" : current?.details?.kind === "file" ? current.details.data.typeLabel : " ";

  const body = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
        <h2 className="text-sm font-semibold">Információ</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Információs panel bezárása"
          className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="flex flex-col items-center gap-3 px-5 pb-5 pt-6 text-center">
          {target.kind === "file" ? (
            <FilePreview file={target.file} className="h-28 w-28 rounded-2xl ring-1 ring-line" iconClassName="h-10 w-10" />
          ) : (
            <div className="flex h-28 w-28 items-center justify-center rounded-2xl bg-amber-400/10 ring-1 ring-line">
              <FolderIcon className="h-14 w-14 text-amber-400" />
            </div>
          )}
          <div className="min-w-0 max-w-full">
            <p className="break-words text-[15px] font-semibold leading-snug">{name}</p>
            <p className="mt-0.5 text-xs text-muted">{typeLabel}</p>
          </div>
        </div>

        {current?.error && (
          <p className="mx-5 mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{current.error}</p>
        )}
        {!current && <LoadingSkeleton />}
        {current?.details?.kind === "file" && <FileSections details={current.details.data} />}
        {current?.details?.kind === "folder" && <FolderSections details={current.details.data} />}
      </div>
    </div>
  );

  if (embedded) {
    return (
      <aside aria-label="Információ" className="h-full w-full bg-surface text-foreground">
        {body}
      </aside>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[65]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <aside
        aria-label="Információ"
        className="absolute inset-y-0 right-0 w-full max-w-sm border-l border-line bg-surface text-foreground shadow-elevated animate-slide-in-right"
      >
        {body}
      </aside>
    </div>
  );
}

function FileSections({ details }: { details: FileDetails }) {
  const { media, photo } = details;
  const hasDimensions = media?.width != null && media?.height != null;

  return (
    <>
      <Section title="Általános">
        <Row label="Típus">{details.typeLabel}</Row>
        <Row label="Kiterjesztés">{details.extension ? `.${details.extension}` : "nincs"}</Row>
        <Row label="MIME-típus">
          <span className="font-mono text-xs">{details.mimeType}</span>
        </Row>
        <Row label="Méret">
          {formatBytes(details.sizeBytes)}
          <span className="block text-xs text-muted">{formatExactBytes(details.sizeBytes)}</span>
        </Row>
        <Row label="Hely">
          <PathLinks segments={details.location} />
        </Row>
        <Row label="Tulajdonos">{details.owner.username}</Row>
      </Section>

      <Section title="Dátumok">
        <Row label="Feltöltve">{formatDateTime(details.createdAt)}</Row>
        {wasModifiedAfterUpload(details.createdAt, details.updatedAt) && (
          <Row label="Módosítva">{formatDateTime(details.updatedAt)}</Row>
        )}
        {photo?.takenAt && <Row label="Készült">{formatNaiveDateTime(photo.takenAt)}</Row>}
      </Section>

      {details.kind === "image" && (hasDimensions || photo) && (
        <Section title="Kép">
          {hasDimensions && media && media.width !== null && media.height !== null && (
            <Row label="Felbontás">
              {formatResolution(media.width, media.height)}
              {(media.width * media.height) / 1_000_000 >= MIN_MEGAPIXELS_TO_SHOW && (
                <span className="block text-xs text-muted">{formatMegapixels(media.width, media.height)}</span>
              )}
            </Row>
          )}
          {photo && (photo.cameraMake || photo.cameraModel) && <Row label="Fényképezőgép">{cameraLabel(photo)}</Row>}
        </Section>
      )}

      {(details.kind === "video" || details.kind === "audio") && media && (
        <Section title={details.kind === "video" ? "Videó" : "Hang"}>
          {media.durationSeconds !== null && <Row label="Hossz">{formatDuration(media.durationSeconds)}</Row>}
          {media.width !== null && media.height !== null && (
            <Row label="Felbontás">{formatResolution(media.width, media.height)}</Row>
          )}
          {media.frameRate !== null && <Row label="Képfrekvencia">{formatFrameRate(media.frameRate)}</Row>}
          {media.videoCodec && (
            <Row label="Videókodek">
              <span className="uppercase">{media.videoCodec}</span>
            </Row>
          )}
          {media.audioCodec && (
            <Row label="Hangkodek">
              <span className="uppercase">{media.audioCodec}</span>
            </Row>
          )}
          {media.audioTrackCount !== null && media.audioTrackCount > 1 && (
            <Row label="Hangsávok">{formatCount(media.audioTrackCount)}</Row>
          )}
          {media.bitRate !== null && <Row label="Bitráta">{formatBitRate(media.bitRate)}</Row>}
        </Section>
      )}
    </>
  );
}

function FolderSections({ details }: { details: FolderDetails }) {
  return (
    <>
      <Section title="Tartalom">
        <Row label="Fájlok">{formatCount(details.fileCount)}</Row>
        <Row label="Almappák">{formatCount(details.subfolderCount)}</Row>
        <Row label="Teljes méret">
          {formatBytes(details.totalSizeBytes)}
          <span className="block text-xs text-muted">{formatExactBytes(details.totalSizeBytes)}</span>
        </Row>
      </Section>
      <Section title="Általános">
        <Row label="Hely">
          <PathLinks segments={details.location} />
        </Row>
        <Row label="Tulajdonos">{details.owner.username}</Row>
      </Section>
      <Section title="Dátumok">
        <Row label="Létrehozva">{formatDateTime(details.createdAt)}</Row>
        {wasModifiedAfterUpload(details.createdAt, details.updatedAt) && (
          <Row label="Módosítva">{formatDateTime(details.updatedAt)}</Row>
        )}
      </Section>
    </>
  );
}

/** Ha a márkanév a típusnév elején is szerepel ("Canon" + "Canon EOS R6"), nem ismételjük meg. */
function cameraLabel(photo: PhotoInfo): string {
  const make = photo.cameraMake ?? "";
  const model = photo.cameraModel ?? "";
  if (make && model.toLowerCase().startsWith(make.toLowerCase())) return model;
  return [make, model].filter(Boolean).join(" ");
}

function PathLinks({ segments }: { segments: FolderPathSegment[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
      <Link href="/" className="text-accent hover:underline">
        Fájlok
      </Link>
      {segments.map((segment) => (
        <span key={segment.id} className="flex items-center gap-1">
          <ChevronRightIcon className="h-3 w-3 text-muted" />
          <Link href={`/folders/${segment.id}`} className="text-accent hover:underline">
            {segment.name}
          </Link>
        </span>
      ))}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line px-5 py-4">
      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</h3>
      <dl className="space-y-2.5">{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-3 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-3 border-t border-line px-5 py-4" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="grid grid-cols-[7rem_1fr] gap-3">
          <div className="h-3.5 animate-pulse rounded bg-surface-hover" />
          <div className="h-3.5 animate-pulse rounded bg-surface-hover" />
        </div>
      ))}
    </div>
  );
}
