"use client";

import { apiClient } from "@/lib/api-client";
import { isAudio, isImage, isVideo, type FileSummary } from "@/lib/types";
import { AudioIcon, FileGenericIcon, ImageIcon, VideoIcon } from "./icons";

interface FilePreviewProps {
  file: FileSummary;
  className?: string;
  iconClassName?: string;
  /** A kiterjesztés-jelvény kis méretű (lista-) nézetben olvashatatlan lenne, ott kikapcsolható. */
  showBadge?: boolean;
}

function extensionBadge(name: string): string | null {
  const dotIndex = name.lastIndexOf(".");
  if (dotIndex <= 0) return null;
  const extension = name.slice(dotIndex + 1);
  return /^[a-z0-9]{1,10}$/i.test(extension) ? extension.slice(0, 4).toUpperCase() : null;
}

/**
 * Egy fájl vizuális képviselője a rácsban, a listában, az információs panelen
 * és a nézegető bélyegképsávjában (11. fejezet). Ha a backend készített
 * miniatűrt (8. fejezet), azt mutatja; ellenkező esetben típus szerinti ikont
 * és kiterjesztés-jelvényt.
 */
export function FilePreview({ file, className = "", iconClassName = "h-8 w-8", showBadge = true }: FilePreviewProps) {
  if (file.thumbnailKey) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- hitelesített, dinamikus tartalom; a next/image nem kezeli a query-tokenes végpontot
      <img
        src={apiClient.buildMediaUrl(`/media/${file.id}/thumbnail`)}
        alt=""
        loading="lazy"
        draggable={false}
        className={`object-cover ${className}`}
      />
    );
  }

  const icon = isImage(file.mimeType) ? (
    <ImageIcon className={iconClassName} />
  ) : isVideo(file.mimeType) ? (
    <VideoIcon className={iconClassName} />
  ) : isAudio(file.mimeType) ? (
    <AudioIcon className={iconClassName} />
  ) : (
    <FileGenericIcon className={iconClassName} />
  );
  const badge = showBadge ? extensionBadge(file.name) : null;

  return (
    <div className={`relative flex items-center justify-center bg-surface-muted text-muted ${className}`}>
      {icon}
      {badge && (
        <span className="absolute bottom-1.5 right-1.5 rounded bg-surface px-1 py-px text-[9px] font-semibold tracking-wide text-muted ring-1 ring-line">
          {badge}
        </span>
      )}
    </div>
  );
}
