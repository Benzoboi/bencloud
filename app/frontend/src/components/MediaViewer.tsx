"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatBytes, isAudio, isImage, isVideo, type FileSummary } from "@/lib/types";
import { FilePreview } from "./FilePreview";
import { downloadFile } from "./files/useEntryActions";
import {
  AudioIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  InfoIcon,
  TrashIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./icons";
import { InfoPanel } from "./InfoPanel";
import { ConfirmDialog } from "./ui/Dialog";
import { useToast } from "./ui/Toast";
import { VideoPlayer } from "./VideoPlayer";

const MIN_SCALE = 1;
const MAX_SCALE = 8;
const ZOOM_STEP = 1.5;
const DOUBLE_CLICK_SCALE = 2.5;
const SWIPE_THRESHOLD_PX = 60;
const DOUBLE_TAP_MS = 300;

interface MediaViewerProps {
  files: FileSummary[];
  index: number;
  onIndexChange?: (index: number) => void;
  onClose: () => void;
  /** Ha meg van adva, a fájl a nézegetőből is törölhető; a hívó távolítja el a listájából. */
  onDeleted?: (file: FileSummary) => void;
  /** Lapozott listánál (Galéria): a lista végén a következő oldal betöltése. */
  hasMore?: boolean;
  onRequestMore?: () => Promise<boolean>;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

/**
 * Kép-, videó- és hangnézegető (11.6 alfejezet).
 *
 * Teljes képernyős, sötét felület felső műveletsávval, oldalsó lapozó
 * gombokkal, alsó bélyegképsávval és beágyazható információs panellel. A
 * nézegető vezérelt komponens: az aktuális indexet a hívó tárolja, így a
 * törlés utáni továbblépést és a lapozott lista bővítését is ő kezeli.
 */
export function MediaViewer({
  files,
  index,
  onIndexChange,
  onClose,
  onDeleted,
  hasMore = false,
  onRequestMore,
}: MediaViewerProps) {
  const toast = useToast();
  const file: FileSummary | undefined = files[index];
  const [infoOpen, setInfoOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const canPrev = index > 0;
  const canNext = index < files.length - 1 || hasMore;
  const fileIsVideo = file ? isVideo(file.mimeType) : false;

  const goTo = useCallback(
    async (next: number) => {
      if (next < 0) return;
      if (next < files.length) {
        onIndexChange?.(next);
        return;
      }
      if (hasMore && onRequestMore && (await onRequestMore())) onIndexChange?.(next);
    },
    [files.length, hasMore, onIndexChange, onRequestMore],
  );

  // Modális ablakként a fókusz a nézegetőbe kerül, bezáráskor pedig visszaáll oda, ahonnan
  // megnyitották. E nélkül a billentyűzet a háttérben, a megnyitáskor fókuszált fájlkártyán
  // maradna, és annak gyorsbillentyűi (I, Del) a nézegető helyett az eredetileg megnyitott
  // fájlra vonatkoznának — ezt a böngészős teszt tárta fel (11.9 alfejezet).
  useEffect(() => {
    const previous = document.activeElement;
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  // A nézegető alatt az oldal ne görgessen.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      if (event.key === "Escape") {
        onClose();
        return;
      }
      const plainKey = !event.ctrlKey && !event.metaKey && !event.altKey;
      if (plainKey && event.key.toLowerCase() === "i") {
        setInfoOpen((open) => !open);
        return;
      }
      if (event.key === "Delete" && onDeleted) {
        setConfirmDelete(true);
        return;
      }
      // Videónál a nyilak a lejátszó tekerését vezérlik (11.6 alfejezet), ott nem lapozunk.
      if (fileIsVideo) return;
      if (event.key === "ArrowLeft") void goTo(index - 1);
      else if (event.key === "ArrowRight") void goTo(index + 1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fileIsVideo, goTo, index, onClose, onDeleted]);

  // A szomszédos képek előtöltése: lapozáskor a következő kép azonnal megjelenik.
  useEffect(() => {
    for (const neighbor of [files[index - 1], files[index + 1]]) {
      if (neighbor && isImage(neighbor.mimeType)) {
        const preload = new Image();
        preload.src = apiClient.buildMediaUrl(`/media/${neighbor.id}/stream`);
      }
    }
  }, [files, index]);

  if (!file) return null;

  async function handleDelete(target: FileSummary) {
    if (!onDeleted) return;
    setDeleting(true);
    try {
      await apiClient.request(`/files/${target.id}`, { method: "DELETE" });
      toast.show(`„${target.name}” a lomtárba került`);
      setConfirmDelete(false);
      onDeleted(target);
    } catch (err) {
      setConfirmDelete(false);
      toast.show(err instanceof ApiError ? err.message : "A törlés sikertelen.", "error");
    } finally {
      setDeleting(false);
    }
  }

  let stage: React.ReactNode;
  if (isImage(file.mimeType)) {
    stage = (
      <ZoomableImage
        key={file.id}
        file={file}
        onSwipe={(direction) => void goTo(direction === "next" ? index + 1 : index - 1)}
      />
    );
  } else if (isVideo(file.mimeType)) {
    stage = (
      <div className="flex h-full w-full items-center justify-center px-2 pb-4 pt-16 sm:px-20">
        <VideoPlayer key={file.id} file={file} />
      </div>
    );
  } else if (isAudio(file.mimeType)) {
    stage = <AudioStage key={file.id} file={file} />;
  } else {
    stage = (
      <UnsupportedStage file={file} onDownload={() => downloadFile(file)} onShowInfo={() => setInfoOpen(true)} />
    );
  }

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Nézegető: ${file.name}`}
      tabIndex={-1}
      className="fixed inset-0 z-[60] flex bg-zinc-950 text-zinc-100 outline-none animate-fade-in"
    >
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="absolute inset-x-0 top-0 z-20 flex items-center gap-1.5 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-2 pb-10 pt-2.5 sm:px-4">
          <ViewerButton label="Bezárás (Esc)" onClick={onClose}>
            <CloseIcon className="h-5 w-5" />
          </ViewerButton>
          <div className="min-w-0 flex-1 px-1.5">
            <p className="truncate text-sm font-medium" title={file.name}>
              {file.name}
            </p>
            <p className="truncate text-xs text-zinc-400">
              {files.length > 1 ? `${index + 1} / ${files.length}${hasMore ? "+" : ""} · ` : ""}
              {formatBytes(file.sizeBytes)}
            </p>
          </div>
          <ViewerButton label="Letöltés" onClick={() => downloadFile(file)}>
            <DownloadIcon className="h-5 w-5" />
          </ViewerButton>
          <ViewerButton label="Információ (I)" pressed={infoOpen} onClick={() => setInfoOpen((open) => !open)}>
            <InfoIcon className="h-5 w-5" />
          </ViewerButton>
          {onDeleted && (
            <ViewerButton label="Törlés (Del)" onClick={() => setConfirmDelete(true)}>
              <TrashIcon className="h-5 w-5" />
            </ViewerButton>
          )}
        </div>

        <div className="relative flex min-h-0 flex-1 items-center justify-center">
          {stage}
          {canPrev && <NavButton side="left" onClick={() => void goTo(index - 1)} />}
          {canNext && <NavButton side="right" onClick={() => void goTo(index + 1)} />}
        </div>

        {files.length > 1 && <Filmstrip files={files} index={index} onSelect={(next) => void goTo(next)} />}
      </div>

      {infoOpen && (
        <div className="absolute inset-y-0 right-0 z-30 w-full max-w-sm border-l border-line shadow-elevated animate-slide-in-right md:static md:w-[22rem] md:max-w-none md:animate-none md:shadow-none">
          <InfoPanel embedded target={{ kind: "file", file }} onClose={() => setInfoOpen(false)} />
        </div>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Fájl törlése"
          message={
            <>
              <strong className="font-medium text-foreground">„{file.name}”</strong> a lomtárba kerül. Onnan később
              visszaállítható, vagy véglegesen törölhető.
            </>
          }
          confirmLabel="Lomtárba helyezés"
          busyLabel="Törlés…"
          busy={deleting}
          onConfirm={() => void handleDelete(file)}
          onClose={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}

interface Point {
  x: number;
  y: number;
}

interface Transform {
  scale: number;
  x: number;
  y: number;
}

type Gesture =
  | { mode: "pan"; startX: number; startY: number; start: Transform; moved: boolean }
  | { mode: "pinch"; startDistance: number; mid: Point; start: Transform };

const IDENTITY: Transform = { scale: 1, x: 0, y: 0 };

/**
 * Nagyítható, mozgatható kép (11.6 alfejezet).
 *
 * A nagyítás a kurzor (érintésnél a két ujj középpontja) körül történik: a
 * kurzor alatti képpont a nagyítás után is a kurzor alatt marad. Ha `t` az
 * eltolás, `s` a nagyítás és `p` a kurzor helye a tartály középpontjához
 * képest, az új eltolás `t' = p − (p − t) · s'/s`. Az eltolás úgy van
 * korlátozva, hogy a kép széle ne húzható beljebb a nézet szélénél.
 */
function ZoomableImage({ file, onSwipe }: { file: FileSummary; onSwipe: (direction: "next" | "prev") => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const transformRef = useRef<Transform>(IDENTITY);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef(0);
  const [transform, setTransform] = useState<Transform>(IDENTITY);
  const [interacting, setInteracting] = useState(false);
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");

  const apply = useCallback((next: Transform) => {
    const container = containerRef.current;
    const image = imageRef.current;
    const scale = clampNumber(next.scale, MIN_SCALE, MAX_SCALE);
    let result = IDENTITY;
    if (container && image && scale > MIN_SCALE) {
      const maxX = Math.max(0, (image.offsetWidth * scale - container.clientWidth) / 2);
      const maxY = Math.max(0, (image.offsetHeight * scale - container.clientHeight) / 2);
      result = { scale, x: clampNumber(next.x, -maxX, maxX), y: clampNumber(next.y, -maxY, maxY) };
    }
    transformRef.current = result;
    setTransform(result);
  }, []);

  const toLocal = useCallback((clientX: number, clientY: number): Point => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clientX - (rect.left + rect.width / 2), y: clientY - (rect.top + rect.height / 2) };
  }, []);

  const zoomAt = useCallback(
    (factor: number, point: Point = { x: 0, y: 0 }) => {
      const current = transformRef.current;
      const scale = clampNumber(current.scale * factor, MIN_SCALE, MAX_SCALE);
      const ratio = scale / current.scale;
      apply({ scale, x: point.x - (point.x - current.x) * ratio, y: point.y - (point.y - current.y) * ratio });
    },
    [apply],
  );

  const toggleZoom = useCallback(
    (point: Point) => {
      if (transformRef.current.scale > MIN_SCALE) apply(IDENTITY);
      else zoomAt(DOUBLE_CLICK_SCALE, point);
    },
    [apply, zoomAt],
  );

  // Görgős nagyítás natív, nem passzív figyelővel: a React `onWheel` passzív,
  // abban a böngésző alapértelmezett görgetése nem tiltható le.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const deltaY = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
      zoomAt(Math.exp(-deltaY * 0.0015), toLocal(event.clientX, event.clientY));
    }
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, [toLocal, zoomAt]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTypingTarget(event.target) || event.ctrlKey || event.metaKey) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomAt(ZOOM_STEP);
      } else if (event.key === "-") {
        event.preventDefault();
        zoomAt(1 / ZOOM_STEP);
      } else if (event.key === "0") {
        event.preventDefault();
        apply(IDENTITY);
      }
    }
    function onResize() {
      apply(transformRef.current);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [apply, zoomAt]);

  function startGesture() {
    const points = [...pointers.current.values()];
    const start = transformRef.current;
    if (points.length === 1) {
      gesture.current = { mode: "pan", startX: points[0].x, startY: points[0].y, start, moved: false };
    } else if (points.length >= 2) {
      const [a, b] = points;
      gesture.current = {
        mode: "pinch",
        startDistance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        mid: toLocal((a.x + b.x) / 2, (a.y + b.y) / 2),
        start,
      };
    }
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setInteracting(true);
    startGesture();
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = gesture.current;
    if (!current) return;
    const points = [...pointers.current.values()];

    if (current.mode === "pan" && points.length === 1) {
      const dx = points[0].x - current.startX;
      const dy = points[0].y - current.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) current.moved = true;
      if (current.start.scale > MIN_SCALE) {
        apply({ scale: current.start.scale, x: current.start.x + dx, y: current.start.y + dy });
      }
    } else if (current.mode === "pinch" && points.length >= 2) {
      const [a, b] = points;
      const distance = Math.hypot(b.x - a.x, b.y - a.y);
      const scale = clampNumber(current.start.scale * (distance / current.startDistance), MIN_SCALE, MAX_SCALE);
      const ratio = scale / current.start.scale;
      apply({
        scale,
        x: current.mid.x - (current.mid.x - current.start.x) * ratio,
        y: current.mid.y - (current.mid.y - current.start.y) * ratio,
      });
    }
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    const point = pointers.current.get(event.pointerId);
    pointers.current.delete(event.pointerId);

    if (current?.mode === "pan" && point && pointers.current.size === 0) {
      const dx = point.x - current.startX;
      const dy = point.y - current.startY;
      // Nagyítás nélkül a vízszintes húzás lapoz (érintőképernyős "swipe").
      if (current.start.scale <= MIN_SCALE && Math.abs(dx) > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
        onSwipe(dx < 0 ? "next" : "prev");
      } else if (!current.moved && event.pointerType !== "mouse") {
        // Érintésnél a böngésző nem küld dblclick eseményt, a dupla koppintást magunk ismerjük fel.
        if (event.timeStamp - lastTap.current < DOUBLE_TAP_MS) {
          toggleZoom(toLocal(point.x, point.y));
          lastTap.current = 0;
        } else {
          lastTap.current = event.timeStamp;
        }
      }
    }

    gesture.current = null;
    if (pointers.current.size > 0) startGesture();
    else setInteracting(false);
  }

  const zoomed = transform.scale > MIN_SCALE;

  return (
    <div
      ref={containerRef}
      data-testid="zoomable-image"
      data-scale={transform.scale.toFixed(2)}
      className={`relative flex h-full w-full touch-none select-none items-center justify-center overflow-hidden px-4 py-16 sm:px-20 ${
        zoomed ? (interacting ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in"
      }`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={(event) => toggleZoom(toLocal(event.clientX, event.clientY))}
    >
      {status === "loading" && (
        <span
          role="status"
          aria-label="Kép betöltése"
          className="absolute h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white"
        />
      )}
      {status === "failed" ? (
        <p className="text-sm text-zinc-400">A kép nem tölthető be.</p>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- hitelesített stream-végpont, a next/image nem alkalmazható
        <img
          ref={imageRef}
          src={apiClient.buildMediaUrl(`/media/${file.id}/stream`)}
          alt={file.name}
          draggable={false}
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("failed")}
          style={{ transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})` }}
          className={`max-h-full max-w-full object-contain will-change-transform ${
            interacting ? "" : "transition-transform duration-150 ease-out"
          } ${status === "loaded" ? "opacity-100" : "opacity-0"}`}
        />
      )}

      {status === "loaded" && (
        <div
          className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-black/60 p-1 text-zinc-100 ring-1 ring-white/10 backdrop-blur"
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <PillButton label="Kicsinyítés (−)" disabled={!zoomed} onClick={() => zoomAt(1 / ZOOM_STEP)}>
            <ZoomOutIcon className="h-4 w-4" />
          </PillButton>
          <button
            type="button"
            onClick={() => apply(IDENTITY)}
            aria-label="Nagyítás visszaállítása (0)"
            title="Nagyítás visszaállítása (0)"
            className="h-8 min-w-[3.25rem] rounded-full px-2 text-xs tabular-nums transition-colors hover:bg-white/10"
          >
            {Math.round(transform.scale * 100)}%
          </button>
          <PillButton label="Nagyítás (+)" disabled={transform.scale >= MAX_SCALE} onClick={() => zoomAt(ZOOM_STEP)}>
            <ZoomInIcon className="h-4 w-4" />
          </PillButton>
        </div>
      )}
    </div>
  );
}

function PillButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10 disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function ViewerButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  /** Csak kapcsoló jellegű gomboknál (pl. információs panel) adandó meg. */
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
        pressed ? "bg-white text-zinc-900" : "text-zinc-200 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function NavButton({ side, onClick }: { side: "left" | "right"; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? "Előző (←)" : "Következő (→)"}
      className={`absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white ring-1 ring-white/10 backdrop-blur transition-colors hover:bg-black/70 sm:flex ${
        side === "left" ? "left-4" : "right-4"
      }`}
    >
      {side === "left" ? <ChevronLeftIcon className="h-6 w-6" /> : <ChevronRightIcon className="h-6 w-6" />}
    </button>
  );
}

function Filmstrip({ files, index, onSelect }: { files: FileSummary[]; index: number; onSelect: (index: number) => void }) {
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [index]);

  return (
    <div className="shrink-0 border-t border-white/10 bg-black/60 px-3 py-2.5 backdrop-blur">
      <div className="mx-auto flex max-w-5xl gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {files.map((candidate, candidateIndex) => (
          <button
            key={candidate.id}
            ref={candidateIndex === index ? activeRef : undefined}
            type="button"
            onClick={() => onSelect(candidateIndex)}
            aria-label={`${candidateIndex + 1}. ${candidate.name}`}
            aria-current={candidateIndex === index || undefined}
            className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg transition-opacity ${
              candidateIndex === index ? "opacity-100 ring-2 ring-white" : "opacity-45 hover:opacity-90"
            }`}
          >
            <FilePreview file={candidate} className="h-full w-full" iconClassName="h-5 w-5" showBadge={false} />
          </button>
        ))}
      </div>
    </div>
  );
}

function AudioStage({ file }: { file: FileSummary }) {
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-6 px-6 text-center">
      <span className="flex h-40 w-40 items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-500/30 to-violet-500/20 ring-1 ring-white/10">
        <AudioIcon className="h-16 w-16 text-indigo-200" />
      </span>
      <p className="max-w-full truncate text-base font-medium">{file.name}</p>
      <audio src={apiClient.buildMediaUrl(`/media/${file.id}/stream`)} controls autoPlay className="w-full">
        A böngésződ nem támogatja a hang lejátszását.
      </audio>
    </div>
  );
}

function UnsupportedStage({
  file,
  onDownload,
  onShowInfo,
}: {
  file: FileSummary;
  onDownload: () => void;
  onShowInfo: () => void;
}) {
  return (
    <div className="flex max-w-sm flex-col items-center gap-5 px-6 text-center">
      <FilePreview file={file} className="h-32 w-32 rounded-3xl" iconClassName="h-12 w-12" />
      <div className="min-w-0 max-w-full">
        <p className="break-words text-base font-medium">{file.name}</p>
        <p className="mt-1 text-sm text-zinc-400">Ehhez a fájltípushoz nincs beépített előnézet.</p>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onDownload}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-4 text-sm font-medium text-zinc-900 transition-colors hover:bg-zinc-200"
        >
          <DownloadIcon className="h-4 w-4" />
          Letöltés
        </button>
        <button
          type="button"
          onClick={onShowInfo}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-white/10 px-4 text-sm font-medium text-white transition-colors hover:bg-white/20"
        >
          <InfoIcon className="h-4 w-4" />
          Információ
        </button>
      </div>
    </div>
  );
}
