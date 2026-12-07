"use client";

import { useEffect, useRef, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import type { AccessLevel, PermissionGrant, UserLookupHit } from "@/lib/types";
import { DialogShell } from "./ui/Dialog";
import { Button } from "./ui/Button";
import { useToast } from "./ui/Toast";
import { ShareIcon, TrashIcon, UserPlusIcon } from "./icons";

interface ShareDialogProps {
  target: { kind: "file" | "folder"; id: string; name: string };
  onClose: () => void;
}

const LOOKUP_DEBOUNCE_MS = 250;
const MIN_LOOKUP_LENGTH = 2;

/**
 * Megosztás-párbeszéd (FR-5, 12.2 alfejezet).
 *
 * A jelenlegi megosztásokat és egy felhasználónév/e-mail alapú
 * autocomplete-mezőt mutat. A keresés a `GET /users/lookup` végpontra épül,
 * amely — a `GET /users` admin-only listától eltérően — bármely bejelentkezett
 * felhasználó számára elérhető, de csak a felhasználónevet adja vissza.
 */
export function ShareDialog({ target, onClose }: ShareDialogProps) {
  const toast = useToast();
  const [grants, setGrants] = useState<PermissionGrant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [accessLevel, setAccessLevel] = useState<AccessLevel>("VIEW");
  const [suggestions, setSuggestions] = useState<UserLookupHit[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const basePath = target.kind === "file" ? `/files/${target.id}` : `/folders/${target.id}`;

  const loadGrants = async () => {
    try {
      setGrants(await apiClient.request<PermissionGrant[]>(`${basePath}/permissions`));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A megosztások betöltése sikertelen.");
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadGrants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basePath]);

  // Debounce-olt felhasználó-kereső: gépelés közben nem indít kérést minden billentyűre.
  useEffect(() => {
    const query = identifier.trim();
    if (query.length < MIN_LOOKUP_LENGTH) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSuggestions([]);
      return;
    }
    const handle = setTimeout(() => {
      apiClient
        .request<UserLookupHit[]>(`/users/lookup?q=${encodeURIComponent(query)}`)
        .then(setSuggestions)
        .catch(() => setSuggestions([]));
    }, LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [identifier]);

  async function share(chosenIdentifier: string) {
    const value = chosenIdentifier.trim();
    if (!value) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiClient.request(`${basePath}/permissions`, {
        method: "POST",
        body: JSON.stringify({ identifier: value, accessLevel }),
      });
      setIdentifier("");
      setSuggestions([]);
      toast.show(`Megosztva ezzel: ${value}`);
      await loadGrants();
      inputRef.current?.focus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "A megosztás sikertelen.");
    } finally {
      setSubmitting(false);
    }
  }

  async function revoke(grant: PermissionGrant) {
    try {
      await apiClient.request(`${basePath}/permissions/${grant.userId}`, { method: "DELETE" });
      toast.show(`Megosztás visszavonva: ${grant.username}`);
      await loadGrants();
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A visszavonás sikertelen.", "error");
    }
  }

  async function changeAccessLevel(grant: PermissionGrant, level: AccessLevel) {
    try {
      await apiClient.request(`${basePath}/permissions`, {
        method: "POST",
        body: JSON.stringify({ identifier: grant.username, accessLevel: level }),
      });
      await loadGrants();
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : "A módosítás sikertelen.", "error");
    }
  }

  return (
    <DialogShell
      title="Megosztás"
      description={
        <>
          <span className="truncate font-medium text-foreground">„{target.name}”</span>{" "}
          {target.kind === "folder" ? "mappa" : "fájl"} megosztása másokkal.
        </>
      }
      icon={
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <ShareIcon className="h-5 w-5" />
        </span>
      }
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void share(identifier);
        }}
        className="relative flex gap-2"
      >
        <div className="relative min-w-0 flex-1">
          <input
            ref={inputRef}
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            placeholder="Felhasználónév vagy e-mail"
            autoComplete="off"
            className="h-10 w-full rounded-lg border border-line bg-surface-muted px-3 text-sm text-foreground outline-none transition placeholder:text-muted focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent/15"
          />
          {suggestions.length > 0 && (
            <ul className="absolute left-0 right-0 top-[calc(100%+4px)] z-10 overflow-hidden rounded-lg border border-line bg-surface shadow-elevated">
              {suggestions.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => void share(hit.username)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover"
                  >
                    <UserPlusIcon className="h-4 w-4 text-muted" />
                    {hit.username}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <select
          value={accessLevel}
          onChange={(event) => setAccessLevel(event.target.value as AccessLevel)}
          className="h-10 shrink-0 rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-accent"
        >
          <option value="VIEW">Megtekintő</option>
          <option value="EDIT">Szerkesztő</option>
        </select>
        <Button type="submit" variant="primary" disabled={submitting || identifier.trim().length === 0}>
          Meghívás
        </Button>
      </form>

      {error && <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      <div className="mt-4">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Hozzáférők</h3>
        {grants === null ? (
          <p className="text-sm text-muted">Betöltés…</p>
        ) : grants.length === 0 ? (
          <p className="text-sm text-muted">Még senkivel sincs megosztva.</p>
        ) : (
          <ul className="max-h-56 space-y-1 overflow-y-auto">
            {grants.map((grant) => (
              <li key={grant.userId} className="flex items-center gap-2 rounded-lg px-1 py-1.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-hover text-xs font-semibold uppercase text-muted">
                  {grant.username.charAt(0)}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{grant.username}</span>
                <select
                  value={grant.accessLevel}
                  onChange={(event) => void changeAccessLevel(grant, event.target.value as AccessLevel)}
                  className="h-8 shrink-0 rounded-md border border-line bg-surface px-1.5 text-xs outline-none focus:border-accent"
                >
                  <option value="VIEW">Megtekintő</option>
                  <option value="EDIT">Szerkesztő</option>
                </select>
                <button
                  type="button"
                  onClick={() => void revoke(grant)}
                  aria-label={`Megosztás visszavonása: ${grant.username}`}
                  title="Megosztás visszavonása"
                  className="shrink-0 rounded-md p-1.5 text-muted transition-colors hover:bg-danger-soft hover:text-danger"
                >
                  <TrashIcon className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Kész
        </Button>
      </div>
    </DialogShell>
  );
}
