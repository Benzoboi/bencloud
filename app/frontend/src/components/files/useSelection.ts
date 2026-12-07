"use client";

import { useCallback, useMemo, useState } from "react";

/**
 * Többes kijelölés állapota (12.3 alfejezet) — egy egyszerű azonosító-halmaz,
 * amelyet a fájlböngésző, a galéria és a keresési találatok is ugyanígy
 * használnak. Mappaváltáskor (vagy bármikor, amikor a lista gyökeresen
 * megváltozik) a hívónak explicit `clear()`-t kell hívnia, mert a halmaz nem
 * tudja magától eldönteni, hogy egy korábban kijelölt azonosító még
 * érvényes-e az új listában.
 */
export function useSelection() {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = useCallback((id: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const clear = useCallback(() => setSelected(new Set()), []);
  const isSelected = useCallback((id: string) => selected.has(id), [selected]);

  return useMemo(
    () => ({ selected, toggle, clear, isSelected, count: selected.size, active: selected.size > 0 }),
    [selected, toggle, clear, isSelected],
  );
}
