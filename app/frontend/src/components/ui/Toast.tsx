"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircleIcon, CloseIcon, InfoIcon, XCircleIcon } from "../icons";

export type ToastTone = "success" | "error" | "info";

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  show: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** A hibaüzenet tovább marad látható, mert azt a felhasználónak el is kell olvasnia. */
const DURATION_MS: Record<ToastTone, number> = { success: 3500, info: 3500, error: 6500 };
const MAX_VISIBLE = 4;

const TONE_ICONS: Record<ToastTone, React.ReactNode> = {
  success: <CheckCircleIcon className="h-[18px] w-[18px] shrink-0 text-emerald-400 dark:text-emerald-600" />,
  error: <XCircleIcon className="h-[18px] w-[18px] shrink-0 text-red-400 dark:text-red-600" />,
  info: <InfoIcon className="h-[18px] w-[18px] shrink-0 text-indigo-300 dark:text-indigo-600" />,
};

/**
 * Rövid visszajelzések a műveletek eredményéről (11.5 alfejezet), a korábbi,
 * az oldal tetején megjelenő és kézzel eltüntetendő hibasávok helyett. Az
 * értesítések `aria-live` régióban jelennek meg, így a képernyőolvasók is
 * felolvassák őket.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const show = useCallback(
    (message: string, tone: ToastTone = "success") => {
      const id = nextId.current++;
      setToasts((current) => [...current.slice(-(MAX_VISIBLE - 1)), { id, message, tone }]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), DURATION_MS[tone]),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach((timer) => clearTimeout(timer));
      active.clear();
    };
  }, []);

  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[90] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-5 sm:items-end"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            data-tone={toast.tone}
            className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl bg-zinc-900 px-4 py-3 text-sm text-zinc-50 shadow-elevated animate-toast-in dark:bg-zinc-100 dark:text-zinc-900"
          >
            {TONE_ICONS[toast.tone]}
            <span className="min-w-0 flex-1 break-words">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Értesítés bezárása"
              className="rounded-md p-0.5 opacity-60 transition-opacity hover:opacity-100"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast csak ToastProvider-en belül használható.");
  }
  return context;
}
