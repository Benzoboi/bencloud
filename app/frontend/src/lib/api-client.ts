import type { FileSummary } from "./types";

const API_BASE = "/api";
const REFRESH_TOKEN_STORAGE_KEY = "szakdoga.refreshToken";

interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * Minden hitelesített kérést egyetlen ponton fut át: az access tokent a
 * memóriában tartja (nem localStorage-ban, hogy XSS esetén ne legyen tartósan
 * kiolvasható), a refresh tokent viszont perzisztálja, hogy egy oldal-
 * újratöltés ne kényszerítsen újra bejelentkezést. 401 válasz esetén egyszer
 * megpróbálja frissíteni a tokent, és megismételni a kérést (7.3 fejezet:
 * refresh token rotáció).
 */
class ApiClient {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private refreshInFlight: Promise<boolean> | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      this.refreshToken = window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
    }
  }

  hasSession(): boolean {
    return this.refreshToken !== null;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  async register(email: string, username: string, password: string): Promise<void> {
    const tokens = await this.parse<TokenPair>(
      await this.rawFetch("/auth/register", {
        method: "POST",
        body: JSON.stringify({ email, username, password }),
      }),
    );
    this.setTokens(tokens);
  }

  async login(email: string, password: string): Promise<void> {
    const tokens = await this.parse<TokenPair>(
      await this.rawFetch("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }),
    );
    this.setTokens(tokens);
  }

  async logout(): Promise<void> {
    if (this.refreshToken) {
      try {
        await this.rawFetch("/auth/logout", {
          method: "POST",
          body: JSON.stringify({ refreshToken: this.refreshToken }),
        });
      } catch {
        // A kijelentkezés helyi állapotát akkor is töröljük, ha a szerver nem érhető el.
      }
    }
    this.setTokens(null);
  }

  /** Oldalbetöltéskor a mentett refresh tokennel próbál munkamenetet visszaállítani. */
  async tryRestoreSession(): Promise<boolean> {
    if (!this.refreshToken) {
      return false;
    }
    return this.refresh();
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res = await this.rawFetch(path, init);
    if (res.status === 401 && this.refreshToken) {
      const refreshed = await this.refresh();
      if (refreshed) {
        res = await this.rawFetch(path, init);
      }
    }
    return this.parse<T>(res);
  }

  /** Autentikált média-URL (kép/videó/audio/letöltés): `<img>`/`<video>` nem tud egyéni fejlécet küldeni, ezért az access token query-paraméterként kerül át (lásd JwtStrategy, backend 9. fejezet). */
  buildMediaUrl(path: string): string {
    const separator = path.includes("?") ? "&" : "?";
    return `${API_BASE}${path}${separator}access_token=${encodeURIComponent(this.accessToken ?? "")}`;
  }

  uploadFile(folderId: string, file: File, onProgress: (percent: number) => void): Promise<FileSummary> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_BASE}/folders/${folderId}/files`);
      if (this.accessToken) {
        xhr.setRequestHeader("Authorization", `Bearer ${this.accessToken}`);
      }
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(JSON.parse(xhr.responseText) as FileSummary);
        } else {
          reject(new ApiError(xhr.status, extractMessage(xhr.responseText) ?? xhr.statusText));
        }
      };
      xhr.onerror = () => reject(new ApiError(0, "Hálózati hiba a feltöltés közben."));
      const formData = new FormData();
      formData.append("file", file);
      xhr.send(formData);
    });
  }

  private setTokens(tokens: TokenPair | null): void {
    this.accessToken = tokens?.accessToken ?? null;
    this.refreshToken = tokens?.refreshToken ?? null;
    if (typeof window !== "undefined") {
      if (tokens) {
        window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, tokens.refreshToken);
      } else {
        window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
      }
    }
  }

  private async refresh(): Promise<boolean> {
    if (!this.refreshToken) {
      return false;
    }
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.doRefresh().finally(() => {
        this.refreshInFlight = null;
      });
    }
    return this.refreshInFlight;
  }

  private async doRefresh(): Promise<boolean> {
    try {
      const tokens = await this.parse<TokenPair>(
        await this.rawFetch("/auth/refresh", {
          method: "POST",
          body: JSON.stringify({ refreshToken: this.refreshToken }),
        }),
      );
      this.setTokens(tokens);
      return true;
    } catch {
      this.setTokens(null);
      return false;
    }
  }

  private rawFetch(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.accessToken) {
      headers.set("Authorization", `Bearer ${this.accessToken}`);
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    return fetch(`${API_BASE}${path}`, { ...init, headers });
  }

  private async parse<T>(res: Response): Promise<T> {
    if (!res.ok) {
      const text = await res.text();
      throw new ApiError(res.status, extractMessage(text) ?? res.statusText);
    }
    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  }
}

function extractMessage(rawBody: string): string | null {
  try {
    const parsed = JSON.parse(rawBody) as { message?: string | string[] };
    if (!parsed.message) {
      return null;
    }
    return Array.isArray(parsed.message) ? parsed.message.join(", ") : parsed.message;
  } catch {
    return null;
  }
}

export const apiClient = new ApiClient();
