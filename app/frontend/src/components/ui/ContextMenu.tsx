"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface ContextMenuAction {
  id: string;
  label: string;
  icon?: React.ReactNode;
  /** Csak tájékoztató címke (pl. "Del"); a gyorsbillentyűt a kiváltó elem kezeli. */
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ContextMenuSeparator {
  id: string;
  separator: true;
}

export type ContextMenuEntry = ContextMenuAction | ContextMenuSeparator;

interface OpenMenu {
  x: number;
  y: number;
  /** "end": a menü jobb széle igazodik az x koordinátához (a "⋯" gomb alá nyíló menü). */
  align: "start" | "end";
  title?: string;
  entries: ContextMenuEntry[];
}

const VIEWPORT_MARGIN = 8;

function isAction(entry: ContextMenuEntry): entry is ContextMenuAction {
  return !("separator" in entry);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

/**
 * Helyi (jobb klikkes) menü kezelése (11.4 alfejezet).
 *
 * A hook egyetlen menüpéldányt kezel: egy új menü megnyitása a korábbit
 * automatikusan lecseréli. Ugyanaz a menü nyitható jobb kattintással, a
 * billentyűzet helyi menü gombjával / Shift+F10-zel (mindkettő `contextmenu`
 * eseményt vált ki), valamint érintőképernyőn a "⋯" gombbal.
 */
export function useContextMenu() {
  const [menu, setMenu] = useState<OpenMenu | null>(null);

  const openFromEvent = useCallback((event: React.MouseEvent, entries: ContextMenuEntry[], title?: string) => {
    event.preventDefault();
    event.stopPropagation();
    // Billentyűzetről kiváltott contextmenu eseménynél a böngészők jellemzően
    // (0, 0) koordinátát adnak: ilyenkor a kiváltó elemhez igazítjuk a menüt.
    if (event.clientX === 0 && event.clientY === 0) {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      setMenu({ x: rect.left + 12, y: rect.top + 12, align: "start", title, entries });
      return;
    }
    setMenu({ x: event.clientX, y: event.clientY, align: "start", title, entries });
  }, []);

  const openFromElement = useCallback((element: HTMLElement, entries: ContextMenuEntry[], title?: string) => {
    const rect = element.getBoundingClientRect();
    setMenu({ x: rect.right, y: rect.bottom + 4, align: "end", title, entries });
  }, []);

  const close = useCallback(() => setMenu(null), []);

  const element = menu ? <ContextMenu menu={menu} onClose={close} /> : null;

  return { openFromEvent, openFromElement, close, element, isOpen: menu !== null };
}

function ContextMenu({ menu, onClose }: { menu: OpenMenu; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  // A menü mérete csak a DOM-ba kerülés után ismert, ezért kirajzolás előtt
  // (layout effect) igazítjuk a nézetablakhoz: ha a kattintás helyén kilógna,
  // a menü a kurzor másik oldalára nyílik. Közvetlen stílusírással, extra
  // renderelés nélkül — a menü addig láthatatlan, így nem "ugrik".
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // offsetWidth/offsetHeight: a transzformáció nélküli méret. A getBoundingClientRect a
    // beúszó animáció (scale 0.96) közben a kicsinyített méretet adná, és a nézet szélén
    // nyitott menü néhány képponttal kilógna — ezt a böngészős teszt tárta fel (11.9 alfejezet).
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const maxLeft = window.innerWidth - width - VIEWPORT_MARGIN;
    const maxTop = window.innerHeight - height - VIEWPORT_MARGIN;

    let left = menu.align === "end" ? menu.x - width : menu.x;
    if (menu.align === "start" && left > maxLeft) left = menu.x - width;
    if (menu.align === "end" && left < VIEWPORT_MARGIN) left = menu.x;
    let top = menu.y;
    if (top > maxTop) top = menu.y - height;

    el.style.left = `${clamp(left, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, maxLeft))}px`;
    el.style.top = `${clamp(top, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, maxTop))}px`;
    el.style.visibility = "visible";
  }, [menu]);

  // Fókuszkezelés: nyitáskor az első menüpont kap fókuszt, záráskor a fókusz
  // visszakerül oda, ahonnan a menüt megnyitották (akadálymentes menü-minta).
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
    return () => {
      if (previous instanceof HTMLElement && document.contains(previous)) previous.focus();
    };
  }, [menu]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) onClose();
    }
    // Rögzítő (capture) fázis + továbbterjedés-tiltás: a menü alatt nyitott
    // nézegető vagy párbeszédablak ne kapja meg ugyanazt az Escape-et.
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    function onScroll(event: Event) {
      if (!ref.current?.contains(event.target as Node)) onClose();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  function handleKeyDown(event: React.KeyboardEvent) {
    // A menün belüli billentyűk ne jussanak el az alatta lévő nézegetőhöz (pl. nyilak).
    event.stopPropagation();
    const items = Array.from(
      ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [],
    );
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (next: number) => items[(next + items.length) % items.length]?.focus();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusAt(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusAt(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusAt(items.length - 1);
    }
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={menu.title ?? "Műveletek"}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      style={{ position: "fixed", left: menu.x, top: menu.y, visibility: "hidden" }}
      className="z-[80] min-w-[13.5rem] max-w-[18rem] rounded-xl border border-line bg-surface/95 p-1 text-sm shadow-elevated backdrop-blur-xl animate-pop-in"
    >
      {menu.title && (
        <div className="truncate px-2.5 pb-1.5 pt-1 text-xs font-medium text-muted" title={menu.title}>
          {menu.title}
        </div>
      )}
      {menu.entries.map((entry) =>
        isAction(entry) ? (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={entry.disabled || undefined}
            onMouseEnter={(event) => event.currentTarget.focus()}
            onClick={() => {
              if (entry.disabled) return;
              onClose();
              entry.onSelect();
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left outline-none transition-colors aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${
              entry.danger ? "text-danger focus:bg-danger-soft" : "text-foreground focus:bg-surface-hover"
            }`}
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center opacity-80">{entry.icon}</span>
            <span className="flex-1 truncate">{entry.label}</span>
            {entry.shortcut && <kbd className="ml-6 font-sans text-xs text-muted">{entry.shortcut}</kbd>}
          </button>
        ) : (
          <div key={entry.id} role="separator" className="mx-1 my-1 h-px bg-line" />
        ),
      )}
    </div>,
    document.body,
  );
}
