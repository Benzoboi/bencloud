"use client";

import { useCallback, useEffect, useState } from "react";
import { AuthGuard } from "@/components/AuthGuard";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/auth-context";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatShortDate } from "@/lib/format";
import type { UserProfile } from "@/lib/types";

function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.request<UserProfile[]>("/users");
      setUsers(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A felhasználók betöltése sikertelen.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Adatbetöltés csatoláskor ("fetch-on-mount", 9. fejezet).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function update(id: string, path: "role" | "active", body: object, successMessage: string) {
    try {
      const updated = await apiClient.request<UserProfile>(`/users/${id}/${path}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setUsers((previous) => previous.map((u) => (u.id === id ? updated : u)));
      toast.show(successMessage);
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A módosítás sikertelen.", "error");
    }
  }

  if (currentUser?.role !== "ADMIN") {
    return <p className="p-8 text-sm text-muted">Ehhez az oldalhoz nincs jogosultságod.</p>;
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Felhasználók</h1>
        <p className="mt-1 text-sm text-muted">Szerepkörök és fiókok kezelése.</p>
      </header>

      {error && <p className="mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b border-line bg-surface-muted/60 text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Felhasználó</th>
                <th className="px-4 py-2.5 font-medium">Szerepkör</th>
                <th className="px-4 py-2.5 font-medium">Regisztrált</th>
                <th className="px-4 py-2.5 font-medium">Állapot</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading
                ? Array.from({ length: 4 }, (_, index) => (
                    <tr key={index}>
                      <td className="px-4 py-3.5" colSpan={4}>
                        <div className="h-4 w-2/3 animate-pulse rounded bg-surface-hover" />
                      </td>
                    </tr>
                  ))
                : users.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    return (
                      <tr key={u.id} className="transition-colors hover:bg-surface-hover/50">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold uppercase text-accent">
                              {u.username.charAt(0)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-medium">
                                {u.username}
                                {isSelf && (
                                  <span className="ml-2 rounded bg-surface-hover px-1.5 py-0.5 text-[10px] font-medium text-muted">
                                    te
                                  </span>
                                )}
                              </p>
                              <p className="truncate text-xs text-muted">{u.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <select
                            value={u.role}
                            disabled={isSelf}
                            aria-label={`${u.username} szerepköre`}
                            onChange={(e) =>
                              void update(u.id, "role", { role: e.target.value }, `${u.username} szerepköre módosítva`)
                            }
                            className="h-8 rounded-lg border border-line bg-surface px-2 text-sm outline-none transition focus:border-accent disabled:opacity-60"
                          >
                            <option value="USER">Felhasználó</option>
                            <option value="ADMIN">Rendszergazda</option>
                          </select>
                        </td>
                        <td className="px-4 py-3 text-muted">{formatShortDate(u.createdAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <Switch
                              checked={u.isActive}
                              disabled={isSelf}
                              label={`${u.username} fiókja aktív`}
                              onChange={(isActive) =>
                                void update(
                                  u.id,
                                  "active",
                                  { isActive },
                                  isActive ? `${u.username} fiókja engedélyezve` : `${u.username} fiókja letiltva`,
                                )
                              }
                            />
                            <span className={u.isActive ? "text-foreground" : "text-muted"}>
                              {u.isActive ? "Aktív" : "Letiltva"}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Switch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-accent" : "bg-surface-hover ring-1 ring-inset ring-line"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export default function AdminPage() {
  return (
    <AuthGuard>
      <AdminUsersPage />
    </AuthGuard>
  );
}
