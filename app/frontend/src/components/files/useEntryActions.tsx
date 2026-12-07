"use client";

import { useCallback, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatCount } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";
import { formatBytes, type FileSummary, type FolderDetails, type FolderSummary } from "@/lib/types";
import { InfoPanel } from "../InfoPanel";
import { ShareDialog } from "../ShareDialog";
import { MoveCopyDialog } from "../MoveCopyDialog";
import { FolderColorDialog } from "../FolderColorDialog";
import { CopyIcon, DownloadIcon, EyeIcon, FolderInputIcon, InfoIcon, PaletteIcon, PencilIcon, ShareIcon, TrashIcon } from "../icons";
import { useContextMenu, type ContextMenuEntry } from "../ui/ContextMenu";
import { ConfirmDialog, PromptDialog } from "../ui/Dialog";
import { useToast } from "../ui/Toast";

export type Entry = { kind: "folder"; folder: FolderSummary } | { kind: "file"; file: FileSummary };

export function entryId(entry: Entry): string {
  return entry.kind === "folder" ? entry.folder.id : entry.file.id;
}

export function entryName(entry: Entry): string {
  return entry.kind === "folder" ? entry.folder.name : entry.file.name;
}

function entryOwnerId(entry: Entry): string {
  return entry.kind === "folder" ? entry.folder.ownerId : entry.file.ownerId;
}

/**
 * Letöltés egy ideiglenes, programozottan "megkattintott" hivatkozással. A
 * backend `Content-Disposition: attachment` fejléccel válaszol (8. fejezet),
 * így a böngésző a lapot nem hagyja el, csak elmenti a fájlt.
 */
export function downloadFile(file: FileSummary): void {
  const link = document.createElement("a");
  link.href = apiClient.buildMediaUrl(`/files/${file.id}/download`);
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

type PendingDialog =
  | { type: "rename"; entry: Entry }
  | { type: "delete"; entry: Entry; folderSummary: FolderDetails | null }
  | { type: "info"; entry: Entry }
  | { type: "share"; entry: Entry }
  | { type: "moveCopy"; mode: "move" | "copy"; entry: Entry }
  | { type: "color"; folder: FolderSummary }
  | null;

interface UseEntryActionsOptions {
  onOpen: (entry: Entry) => void;
  /** Sikeres átnevezés után hívódik, hogy a hívó a listát újratöltés nélkül frissíthesse. */
  onRenamed: (entry: Entry, newName: string) => void;
  /** Sikeres törlés (lomtárba helyezés) után hívódik, hogy a hívó eltávolíthassa az elemet a listájából. */
  onDeleted: (entry: Entry) => void;
  /**
   * Sikeres áthelyezés vagy másolás után hívódik — a hívó ilyenkor a legegyszerűbb, ha
   * újratölti a mappa tartalmát, mert az áthelyezett elem el is tűnhet az aktuális
   * nézetből (más mappába került), a másolat pedig meg is jelenhet benne.
   */
  onMovedOrCopied?: () => void;
}

/**
 * A fájlokon és mappákon végezhető műveletek közös logikája (11.4–11.5,
 * 12.2–12.6 alfejezet).
 *
 * A fájlböngésző, a galéria és a keresési találatok ugyanazt a helyi menüt,
 * ugyanazokat a gyorsbillentyűket és ugyanazokat a párbeszédablakokat
 * használják: a hook adja a menü tartalmát, a párbeszédablakok állapotát és a
 * kirajzolandó elemeket, a hívó komponens pedig csak a saját listáját frissíti.
 *
 * A "Megosztás" menüpont tudatosan csak a tulajdonosnak jelenik meg — a
 * megosztás kezelése kizárólag az ő döntése lehet (12.2 alfejezet) —, az
 * áthelyezés/másolás/átnevezés/törlés/szín viszont mindenkinek megjelenik, aki
 * láthatja az elemet: a tényleges jogosultságot (EDIT szükséges) a szerver
 * ellenőrzi, egy hibás kísérlet esetén a felhasználó egyértelmű hibaüzenetet
 * kap toast formájában, ahelyett hogy a kliens duplikálná a szerver
 * jogosultsági logikáját.
 */
export function useEntryActions({ onOpen, onRenamed, onDeleted, onMovedOrCopied }: UseEntryActionsOptions) {
  const { user } = useAuth();
  const toast = useToast();
  const menu = useContextMenu();
  const [dialog, setDialog] = useState<PendingDialog>(null);
  const [busy, setBusy] = useState(false);
  const [menuEntryId, setMenuEntryId] = useState<string | null>(null);

  const requestRename = useCallback((entry: Entry) => setDialog({ type: "rename", entry }), []);
  const showInfo = useCallback((entry: Entry) => setDialog({ type: "info", entry }), []);
  const requestShare = useCallback((entry: Entry) => setDialog({ type: "share", entry }), []);
  const requestMove = useCallback((entry: Entry) => setDialog({ type: "moveCopy", mode: "move", entry }), []);
  const requestCopy = useCallback((entry: Entry) => setDialog({ type: "moveCopy", mode: "copy", entry }), []);
  const requestColor = useCallback((folder: FolderSummary) => setDialog({ type: "color", folder }), []);

  const requestDelete = useCallback((entry: Entry) => {
    setDialog({ type: "delete", entry, folderSummary: null });
    if (entry.kind !== "folder") return;
    // Mappánál a megerősítő ablak a teljes tartalmat is összesíti, hogy látható
    // legyen, mennyi adat vész el vele együtt. Az összesítő hiánya nem akadályozza a törlést.
    apiClient
      .request<FolderDetails>(`/folders/${entry.folder.id}/details`)
      .then((summary) =>
        setDialog((current) =>
          current?.type === "delete" && entryId(current.entry) === entry.folder.id
            ? { ...current, folderSummary: summary }
            : current,
        ),
      )
      .catch(() => undefined);
  }, []);

  function buildEntries(entry: Entry): ContextMenuEntry[] {
    const isOwner = user !== null && entryOwnerId(entry) === user.id;
    const entries: ContextMenuEntry[] = [
      {
        id: "open",
        label: "Megnyitás",
        icon: <EyeIcon className="h-4 w-4" />,
        shortcut: "Enter",
        onSelect: () => onOpen(entry),
      },
    ];
    if (entry.kind === "file") {
      entries.push({
        id: "download",
        label: "Letöltés",
        icon: <DownloadIcon className="h-4 w-4" />,
        onSelect: () => downloadFile(entry.file),
      });
    }
    entries.push(
      { id: "separator-edit", separator: true },
      {
        id: "rename",
        label: "Átnevezés",
        icon: <PencilIcon className="h-4 w-4" />,
        shortcut: "F2",
        onSelect: () => requestRename(entry),
      },
      {
        id: "move",
        label: "Áthelyezés ide…",
        icon: <FolderInputIcon className="h-4 w-4" />,
        onSelect: () => requestMove(entry),
      },
      {
        id: "copy",
        label: "Másolás ide…",
        icon: <CopyIcon className="h-4 w-4" />,
        onSelect: () => requestCopy(entry),
      },
    );
    if (entry.kind === "folder") {
      entries.push({
        id: "color",
        label: "Mappaszín…",
        icon: <PaletteIcon className="h-4 w-4" />,
        onSelect: () => requestColor(entry.folder),
      });
    }
    if (isOwner) {
      entries.push({
        id: "share",
        label: "Megosztás…",
        icon: <ShareIcon className="h-4 w-4" />,
        onSelect: () => requestShare(entry),
      });
    }
    entries.push(
      {
        id: "info",
        label: "Információ",
        icon: <InfoIcon className="h-4 w-4" />,
        shortcut: "I",
        onSelect: () => showInfo(entry),
      },
      { id: "separator-danger", separator: true },
      {
        id: "delete",
        label: "Törlés",
        icon: <TrashIcon className="h-4 w-4" />,
        shortcut: "Del",
        danger: true,
        onSelect: () => requestDelete(entry),
      },
    );
    return entries;
  }

  function openMenu(event: React.MouseEvent, entry: Entry) {
    setMenuEntryId(entryId(entry));
    menu.openFromEvent(event, buildEntries(entry), entryName(entry));
  }

  function openMenuFromButton(element: HTMLElement, entry: Entry) {
    setMenuEntryId(entryId(entry));
    menu.openFromElement(element, buildEntries(entry), entryName(entry));
  }

  /** A fókuszált elem gyorsbillentyűi — pontosan azok, amelyeket a menü is feltüntet. */
  function handleKeyDown(event: React.KeyboardEvent, entry: Entry) {
    // A belső "⋯" gomb saját billentyűeseményeit nem írjuk felül.
    if (event.target !== event.currentTarget) return;
    const plainKey = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen(entry);
    } else if (event.key === "F2") {
      event.preventDefault();
      requestRename(entry);
    } else if (event.key === "Delete") {
      event.preventDefault();
      requestDelete(entry);
    } else if (plainKey && event.key.toLowerCase() === "i") {
      event.preventDefault();
      showInfo(entry);
    }
  }

  async function rename(entry: Entry, newName: string) {
    setDialog(null);
    try {
      const path = entry.kind === "folder" ? `/folders/${entry.folder.id}` : `/files/${entry.file.id}`;
      await apiClient.request(path, { method: "PATCH", body: JSON.stringify({ name: newName }) });
      toast.show(`Átnevezve: „${newName}”`);
      onRenamed(entry, newName);
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "Az átnevezés sikertelen.", "error");
    }
  }

  async function remove(entry: Entry) {
    setBusy(true);
    try {
      const path = entry.kind === "folder" ? `/folders/${entry.folder.id}` : `/files/${entry.file.id}`;
      await apiClient.request(path, { method: "DELETE" });
      setDialog(null);
      toast.show(`„${entryName(entry)}” a lomtárba került`);
      onDeleted(entry);
    } catch (err) {
      setDialog(null);
      toast.show(err instanceof ApiError ? err.message : "A törlés sikertelen.", "error");
    } finally {
      setBusy(false);
    }
  }

  const elements = (
    <>
      {menu.element}
      {dialog?.type === "rename" && (
        <PromptDialog
          title={dialog.entry.kind === "folder" ? "Mappa átnevezése" : "Fájl átnevezése"}
          label="Új név"
          initialValue={entryName(dialog.entry)}
          selectBaseName={dialog.entry.kind === "file"}
          confirmLabel="Átnevezés"
          onSubmit={(value) => void rename(dialog.entry, value)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "delete" && (
        <ConfirmDialog
          title={dialog.entry.kind === "folder" ? "Mappa törlése" : "Fájl törlése"}
          message={<DeleteMessage entry={dialog.entry} folderSummary={dialog.folderSummary} />}
          confirmLabel="Lomtárba helyezés"
          busyLabel="Törlés…"
          busy={busy}
          onConfirm={() => void remove(dialog.entry)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "info" && <InfoPanel target={dialog.entry} onClose={() => setDialog(null)} />}
      {dialog?.type === "share" && (
        <ShareDialog
          target={{ kind: dialog.entry.kind, id: entryId(dialog.entry), name: entryName(dialog.entry) }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "moveCopy" && (
        <MoveCopyDialog
          mode={dialog.mode}
          entry={{ kind: dialog.entry.kind, id: entryId(dialog.entry), name: entryName(dialog.entry) }}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            toast.show(dialog.mode === "move" ? "Áthelyezve" : "Másolat létrehozva");
            onMovedOrCopied?.();
          }}
        />
      )}
      {dialog?.type === "color" && (
        <FolderColorDialog
          folder={dialog.folder}
          onClose={() => setDialog(null)}
          onChanged={() => onMovedOrCopied?.()}
        />
      )}
    </>
  );

  return {
    openMenu,
    openMenuFromButton,
    openCustomMenu: menu.openFromEvent,
    handleKeyDown,
    requestRename,
    requestDelete,
    requestShare,
    requestMove,
    requestCopy,
    requestColor,
    showInfo,
    elements,
    /** Annak az elemnek az azonosítója, amelyiken a helyi menü éppen nyitva van (kiemeléshez). */
    menuEntryId: menu.isOpen ? menuEntryId : null,
  };
}

function DeleteMessage({ entry, folderSummary }: { entry: Entry; folderSummary: FolderDetails | null }) {
  const name = <strong className="font-medium text-foreground">„{entryName(entry)}”</strong>;

  if (entry.kind === "file") {
    return <>{name} a lomtárba kerül. Onnan később visszaállítható, vagy véglegesen törölhető.</>;
  }

  let contents: React.ReactNode = <span className="mt-2 block text-xs">A tartalom összesítése…</span>;
  if (folderSummary) {
    const { fileCount, subfolderCount, totalSizeBytes } = folderSummary;
    contents =
      fileCount === 0 && subfolderCount === 0 ? (
        <span className="mt-2 block">A mappa üres.</span>
      ) : (
        <span className="mt-2 block">
          Vele együtt a lomtárba kerül <strong className="font-medium text-foreground">{formatCount(fileCount)} fájl</strong> és{" "}
          <strong className="font-medium text-foreground">{formatCount(subfolderCount)} almappa</strong> (
          {formatBytes(totalSizeBytes)}).
        </span>
      );
  }

  return (
    <>
      A(z) {name} mappa a teljes tartalmával együtt a lomtárba kerül. Onnan később visszaállítható, vagy véglegesen
      törölhető.
      {contents}
    </>
  );
}
