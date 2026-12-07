"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangleIcon } from "../icons";
import { Button } from "./Button";

interface DialogShellProps {
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Egységes modális ablak (11.2 alfejezet): elmosott háttér, beúszó panel,
 * Escape-re és háttérkattintásra záródik, és akadálymentesen jelöli magát
 * (`role="dialog"`, `aria-modal`, címkézett cím és leírás).
 *
 * Az Escape-figyelő rögzítő (capture) fázisban fut és leállítja a továbbterjedést:
 * a nézegetőből nyitott ablak bezárása így nem zárja be a nézegetőt is.
 */
export function DialogShell({ title, description, icon, onClose, children }: DialogShellProps) {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-4 backdrop-blur-[2px] animate-fade-in sm:items-center"
      onMouseDown={(event) => {
        // mousedown és nem click: egy input-mezőben kezdett, a háttéren véget érő
        // szövegkijelölés ne zárja be véletlenül az ablakot.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 text-foreground shadow-elevated animate-pop-in"
      >
        <div className="flex items-start gap-4">
          {icon}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold tracking-tight">
              {title}
            </h2>
            {description && (
              <div id={descriptionId} className="mt-1.5 break-words text-sm leading-relaxed text-muted">
                {description}
              </div>
            )}
          </div>
        </div>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

interface PromptDialogProps {
  title: string;
  label: string;
  description?: React.ReactNode;
  initialValue?: string;
  confirmLabel?: string;
  /**
   * Fájl átnevezésekor csak a kiterjesztés előtti rész legyen kijelölve, így a
   * gépelés nem írja felül véletlenül a kiterjesztést — a Windows Intéző és a
   * macOS Finder viselkedésével egyezően.
   */
  selectBaseName?: boolean;
  onSubmit: (value: string) => void;
  onClose: () => void;
}

export function PromptDialog({
  title,
  label,
  description,
  initialValue = "",
  confirmLabel = "Mentés",
  selectBaseName = false,
  onSubmit,
  onClose,
}: PromptDialogProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    const dotIndex = selectBaseName ? initialValue.lastIndexOf(".") : -1;
    input.setSelectionRange(0, dotIndex > 0 ? dotIndex : initialValue.length);
  }, [initialValue, selectBaseName]);

  const trimmed = value.trim();

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!trimmed) return;
    if (trimmed === initialValue.trim()) {
      onClose();
      return;
    }
    onSubmit(trimmed);
  }

  return (
    <DialogShell title={title} description={description} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <label htmlFor={inputId} className="mb-1.5 block text-xs font-medium text-muted">
          {label}
        </label>
        <input
          id={inputId}
          ref={inputRef}
          value={value}
          maxLength={255}
          onChange={(event) => setValue(event.target.value)}
          className="w-full rounded-lg border border-line bg-surface-muted px-3 py-2 text-sm text-foreground outline-none transition focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent/15"
        />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Mégse
          </Button>
          <Button type="submit" variant="primary" disabled={!trimmed}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}

interface ConfirmDialogProps {
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Megerősítő ablak visszafordíthatatlan műveletekhez (11.5 alfejezet). A fókusz
 * szándékosan a "Mégse" gombra kerül: egy reflexből leütött Enter így nem töröl.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = "Törlés",
  busyLabel = "Folyamatban…",
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  return (
    <DialogShell
      title={title}
      description={message}
      onClose={busy ? () => undefined : onClose}
      icon={
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
          <AlertTriangleIcon className="h-5 w-5" />
        </span>
      }
    >
      <div className="flex justify-end gap-2">
        <Button ref={cancelRef} variant="secondary" onClick={onClose} disabled={busy}>
          Mégse
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>
          {busy ? busyLabel : confirmLabel}
        </Button>
      </div>
    </DialogShell>
  );
}
