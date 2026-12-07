"use client";

import { formatShortDate } from "@/lib/format";
import { folderIconColorClass, formatBytes, isVideo } from "@/lib/types";
import { FilePreview } from "./FilePreview";
import { entryName, type Entry } from "./files/useEntryActions";
import { CheckIcon, FolderIcon, MoreHorizontalIcon, PlayIcon } from "./icons";

interface EntryTileProps {
  entry: Entry;
  viewMode: "grid" | "list";
  /** Igaz, ha az elemen éppen nyitva van a helyi menü. */
  highlighted: boolean;
  selected: boolean;
  /** Igaz, ha legalább egy elem ki van jelölve — ilyenkor minden elemen látszik a jelölőnégyzet, nem csak hoverre. */
  selectionActive: boolean;
  /** Igaz, ha ez az elem épp húzás alatt áll (12.3 alfejezet — húzd-és-dobd áthelyezés). */
  isDragging?: boolean;
  /** Igaz, ha egy húzott elem éppen efölött lebeg — csak mappáknál értelmes. */
  isDropTarget?: boolean;
  onOpen: (entry: Entry) => void;
  onToggleSelect: (entry: Entry, event: React.MouseEvent) => void;
  onContextMenu: (event: React.MouseEvent, entry: Entry) => void;
  onMenuButton: (element: HTMLElement, entry: Entry) => void;
  onKeyDown: (event: React.KeyboardEvent, entry: Entry) => void;
  onDragStart?: (event: React.DragEvent, entry: Entry) => void;
  onDragEnd?: () => void;
  /** Csak mappa-típusú elemre hívódik: egy húzott elem fölé kerül. */
  onDragOverTarget?: (event: React.DragEvent, entry: Entry) => void;
  onDragLeaveTarget?: (entry: Entry) => void;
  onDropTarget?: (event: React.DragEvent, entry: Entry) => void;
}

/**
 * Egy mappa vagy fájl megjelenítése a fájlböngészőben (11.4, 12.3 alfejezet).
 *
 * Az elem fókuszálható (`tabIndex=0`), így billentyűzettel is bejárható; a
 * helyi menü jobb kattintással, a billentyűzet helyi menü gombjával, illetve
 * érintőképernyőn a mindig látható "⋯" gombbal nyitható. A jelölőnégyzet
 * hoverre (vagy már aktív kijelölés esetén mindig) jelenik meg — a tömeges
 * műveletekhez (12.3 alfejezet). Az elem húzható (`draggable`) is: mappára
 * ejtve áthelyezi (12.3 alfejezet, húzd-és-dobd áthelyezés) — a fájlok célpontja
 * sosem mappa-e (`entry.kind === "folder"`), ezért az ejtési eseményeket csak
 * a mappa-ág köti be.
 */
export function EntryTile({
  entry,
  viewMode,
  highlighted,
  selected,
  selectionActive,
  isDragging = false,
  isDropTarget = false,
  onOpen,
  onToggleSelect,
  onContextMenu,
  onMenuButton,
  onKeyDown,
  onDragStart,
  onDragEnd,
  onDragOverTarget,
  onDragLeaveTarget,
  onDropTarget,
}: EntryTileProps) {
  const name = entryName(entry);
  const folderColorClass = entry.kind === "folder" ? folderIconColorClass(entry.folder.color) : "";
  const interactionProps = {
    role: "button",
    tabIndex: 0,
    "aria-label": name,
    "data-highlighted": highlighted || undefined,
    "data-selected": selected || undefined,
    "data-dragging": isDragging || undefined,
    draggable: true,
    onClick: () => onOpen(entry),
    onContextMenu: (event: React.MouseEvent) => onContextMenu(event, entry),
    onKeyDown: (event: React.KeyboardEvent) => onKeyDown(event, entry),
    onDragStart: (event: React.DragEvent) => onDragStart?.(event, entry),
    onDragEnd: () => onDragEnd?.(),
  } as const;
  // Ejtési célpont csak mappánál értelmes — fájlra soha nem lehet áthelyezni.
  const dropTargetProps =
    entry.kind === "folder"
      ? ({
          "data-drop-target": isDropTarget || undefined,
          onDragOver: (event: React.DragEvent) => onDragOverTarget?.(event, entry),
          onDragLeave: () => onDragLeaveTarget?.(entry),
          onDrop: (event: React.DragEvent) => onDropTarget?.(event, entry),
        } as const)
      : ({} as const);

  const menuButton = (className: string) => (
    <button
      type="button"
      aria-label={`Műveletek: ${name}`}
      aria-haspopup="menu"
      onClick={(event) => {
        event.stopPropagation();
        onMenuButton(event.currentTarget, entry);
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-foreground transition-[opacity,background-color] duration-150 ${className}`}
    >
      <MoreHorizontalIcon className="h-4 w-4" />
    </button>
  );

  const checkbox = (className: string) => (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      aria-label={selected ? `${name} kijelölésének megszüntetése` : `${name} kijelölése`}
      onClick={(event) => {
        event.stopPropagation();
        onToggleSelect(entry, event);
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
        selected ? "border-accent bg-accent text-accent-foreground" : "border-white/70 bg-black/25 text-transparent backdrop-blur hover:border-white"
      } ${className}`}
    >
      <CheckIcon className="h-3.5 w-3.5" />
    </button>
  );

  const lightCheckbox = (className: string) => (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      aria-label={selected ? `${name} kijelölésének megszüntetése` : `${name} kijelölése`}
      onClick={(event) => {
        event.stopPropagation();
        onToggleSelect(entry, event);
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
        selected ? "border-accent bg-accent text-accent-foreground" : "border-line text-transparent hover:border-accent"
      } ${className}`}
    >
      <CheckIcon className="h-3 w-3" />
    </button>
  );

  if (viewMode === "list") {
    return (
      <div
        {...interactionProps}
        {...dropTargetProps}
        className="group grid cursor-pointer select-none grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-3 py-2 outline-none transition-colors last:border-b-0 hover:bg-surface-hover/70 focus-visible:bg-surface-hover data-[highlighted]:bg-accent-soft data-[selected]:bg-accent-soft data-[dragging]:opacity-40 data-[drop-target]:bg-accent-soft data-[drop-target]:ring-2 data-[drop-target]:ring-inset data-[drop-target]:ring-accent sm:grid-cols-[auto_minmax(0,1fr)_6.5rem_9rem_2rem]"
      >
        {lightCheckbox(selectionActive ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
        <div className="flex min-w-0 items-center gap-3">
          {entry.kind === "folder" ? (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400/10">
              <FolderIcon className={`h-5 w-5 ${folderColorClass}`} />
            </span>
          ) : (
            <FilePreview file={entry.file} className="h-9 w-9 shrink-0 rounded-lg" iconClassName="h-4 w-4" showBadge={false} />
          )}
          <span className="truncate text-sm font-medium" title={name}>
            {name}
          </span>
        </div>
        <span className="hidden text-right text-sm tabular-nums text-muted sm:block">
          {entry.kind === "file" ? formatBytes(entry.file.sizeBytes) : "—"}
        </span>
        <span className="hidden text-sm text-muted sm:block">
          {formatShortDate(entry.kind === "file" ? entry.file.createdAt : entry.folder.createdAt)}
        </span>
        {menuButton("opacity-60 hover:bg-surface group-hover:opacity-100 focus-visible:opacity-100")}
      </div>
    );
  }

  if (entry.kind === "folder") {
    return (
      <div
        {...interactionProps}
        {...dropTargetProps}
        className="group flex cursor-pointer select-none items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 outline-none transition-[border-color,box-shadow] duration-150 hover:border-accent/35 hover:shadow-elevated focus-visible:border-accent focus-visible:ring-4 focus-visible:ring-accent/15 data-[highlighted]:border-accent data-[highlighted]:ring-4 data-[highlighted]:ring-accent/15 data-[selected]:border-accent data-[selected]:ring-4 data-[selected]:ring-accent/15 data-[dragging]:opacity-40 data-[drop-target]:border-accent data-[drop-target]:bg-accent-soft data-[drop-target]:ring-4 data-[drop-target]:ring-accent/30"
      >
        {lightCheckbox(selectionActive ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400/10">
          <FolderIcon className={`h-5 w-5 ${folderColorClass}`} />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={name}>
          {name}
        </span>
        {menuButton(
          "opacity-0 hover:bg-surface-hover group-hover:opacity-100 focus-visible:opacity-100 group-data-[highlighted]:opacity-100 [@media(hover:none)]:opacity-100",
        )}
      </div>
    );
  }

  const { file } = entry;
  return (
    <div
      {...interactionProps}
      className="group relative flex cursor-pointer select-none flex-col overflow-hidden rounded-xl border border-line bg-surface outline-none transition-[border-color,box-shadow] duration-150 hover:border-accent/35 hover:shadow-elevated focus-visible:border-accent focus-visible:ring-4 focus-visible:ring-accent/15 data-[highlighted]:border-accent data-[highlighted]:ring-4 data-[highlighted]:ring-accent/15 data-[selected]:border-accent data-[selected]:ring-4 data-[selected]:ring-accent/15 data-[dragging]:opacity-40"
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
        {checkbox(`absolute left-2 top-2 ${selectionActive ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`)}
        {menuButton(
          "absolute right-2 top-2 bg-surface/90 opacity-0 shadow-sm ring-1 ring-line backdrop-blur hover:bg-surface group-hover:opacity-100 focus-visible:opacity-100 group-data-[highlighted]:opacity-100 [@media(hover:none)]:opacity-100",
        )}
      </div>
      <div className="min-w-0 px-3 py-2.5">
        <p className="truncate text-[13px] font-medium" title={name}>
          {name}
        </p>
        <p className="mt-0.5 truncate text-xs text-muted">
          {formatBytes(file.sizeBytes)} · {formatShortDate(file.createdAt)}
        </p>
      </div>
    </div>
  );
}
