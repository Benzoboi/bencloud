"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiClient } from "./api-client";
import type { UserProfile } from "./types";

interface AuthContextValue {
  user: UserProfile | null;
  /** Amíg igaz, a munkamenet visszaállítása (mentett refresh token alapján) folyamatban van — ez alatt nem szabad a bejelentkezési oldalra irányítani. */
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadProfile = useCallback(async () => {
    const profile = await apiClient.request<UserProfile>("/users/me");
    setUser(profile);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      const restored = await apiClient.tryRestoreSession();
      if (restored) {
        try {
          await loadProfile();
        } catch {
          setUser(null);
        }
      }
      if (!cancelled) {
        setIsLoading(false);
      }
    }
    void restore();
    return () => {
      cancelled = true;
    };
  }, [loadProfile]);

  const login = useCallback(
    async (email: string, password: string) => {
      await apiClient.login(email, password);
      await loadProfile();
    },
    [loadProfile],
  );

  const register = useCallback(
    async (email: string, username: string, password: string) => {
      await apiClient.register(email, username, password);
      await loadProfile();
    },
    [loadProfile],
  );

  const logout = useCallback(async () => {
    await apiClient.logout();
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, isLoading, login, register, logout }),
    [user, isLoading, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth csak AuthProvider-en belül használható.");
  }
  return context;
}
