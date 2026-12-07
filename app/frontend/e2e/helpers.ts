import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const FIXTURES_DIR = path.join(__dirname, "fixtures");
const SCREENSHOT_DIR = path.join(__dirname, "..", "..", "..", "dokumentacio", "kepek");

export interface TestUser {
  email: string;
  username: string;
  password: string;
  accessToken: string;
}

interface FolderResponse {
  id: string;
  name: string;
}

interface FolderContentsResponse {
  files: { name: string; mimeType: string; thumbnailKey: string | null }[];
}

/** Minden teszt saját, egyedi felhasználóval dolgozik, így a futások nem zavarják egymást. */
export async function registerUser(request: APIRequestContext): Promise<TestUser> {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const credentials = {
    email: `e2e-ui-${suffix}@teszt.hu`,
    username: `e2eui${suffix}`,
    password: "Jelszo12345",
  };
  const response = await request.post("/api/auth/register", { data: credentials });
  expect(response.ok(), await response.text()).toBeTruthy();
  const { accessToken } = (await response.json()) as { accessToken: string };
  return { ...credentials, accessToken };
}

function authHeaders(user: TestUser) {
  return { Authorization: `Bearer ${user.accessToken}` };
}

export async function createFolder(
  request: APIRequestContext,
  user: TestUser,
  name: string,
  parentId?: string,
): Promise<FolderResponse> {
  const response = await request.post("/api/folders", {
    headers: authHeaders(user),
    data: { name, ...(parentId ? { parentId } : {}) },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as FolderResponse;
}

export async function uploadFile(
  request: APIRequestContext,
  user: TestUser,
  folderId: string,
  fileName: string,
  mimeType: string,
): Promise<void> {
  const buffer = await readFile(path.join(FIXTURES_DIR, fileName));
  const response = await request.post(`/api/folders/${folderId}/files`, {
    headers: authHeaders(user),
    multipart: { file: { name: fileName, mimeType, buffer } },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

/**
 * A miniatűrök a backendben aszinkron készülnek el (8. fejezet): a tesztek és a
 * képernyőképek csak akkor indulnak, ha minden képhez és videóhoz elkészült.
 */
export async function waitForThumbnails(request: APIRequestContext, user: TestUser, folderId: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/folders/${folderId}/contents`, { headers: authHeaders(user) });
        const { files } = (await response.json()) as FolderContentsResponse;
        return files
          .filter((file) => file.mimeType.startsWith("image/") || file.mimeType.startsWith("video/"))
          .every((file) => file.thumbnailKey !== null);
      },
      { timeout: 30_000, intervals: [500] },
    )
    .toBe(true);
}

/**
 * A `takenAt` (EXIF felvételi idő) a backendben aszinkron detektálódik
 * feltöltéskor, ugyanúgy, ahogy a miniatűrök (14. fejezet) — a Galéria
 * dátumtartomány-szűrős tesztjei csak akkor indulnak, ha ez lefutott a képre.
 * A `takenAt` maga nincs benne a `FileSummaryDto`-ban (dokumentált
 * egyszerűsítés), ezért a detektálás befejeződését a szűrőn keresztül, közvetve
 * várjuk meg: az adott napi tartományra szűrve a fájlnak pontosan meg kell jelennie.
 */
export async function waitForTakenAtInRange(
  request: APIRequestContext,
  user: TestUser,
  fileName: string,
  takenFrom: string,
  takenTo: string,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const response = await request.get(
          `/api/files?type=image&q=${encodeURIComponent(fileName)}&takenFrom=${takenFrom}&takenTo=${takenTo}`,
          { headers: authHeaders(user) },
        );
        const { total } = (await response.json()) as { total: number };
        return total;
      },
      { timeout: 15_000, intervals: [500] },
    )
    .toBe(1);
}

export async function deleteFolder(request: APIRequestContext, user: TestUser, folderId: string): Promise<void> {
  await request.delete(`/api/folders/${folderId}`, { headers: authHeaders(user) });
}

/**
 * Bejelentkezett munkamenet az űrlap kitöltése nélkül. A frontend a refresh
 * tokent a localStorage-ban tartja (9. fejezet), és oldalbetöltéskor abból
 * állítja vissza a munkamenetet. A refresh token a rotáció miatt egyszer
 * használatos, ezért minden teszt friss bejelentkezéssel kér újat.
 *
 * A tokent egy azonos originű, de az alkalmazás kódját nem futtató címen
 * (`/favicon.ico`) írjuk be. Egy alkalmazásoldalon (pl. `/login`) ugyanis az
 * AuthProvider azonnal visszaállítaná az *előző* felhasználó munkamenetét, és ha
 * ez a frissítés a beírás után ér véget, a rotált tokennel felülírná az újat — a
 * teszt ekkor csendben az előző felhasználóként folytatódna (versenyhelyzet).
 */
export async function signIn(page: Page, request: APIRequestContext, user: TestUser, target = "/"): Promise<void> {
  const response = await request.post("/api/auth/login", {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  const { refreshToken } = (await response.json()) as { refreshToken: string };
  await page.goto("/favicon.ico");
  await page.evaluate((token) => window.localStorage.setItem("szakdoga.refreshToken", token), refreshToken);
  await page.goto(target);
}

/** Képernyőkép a dokumentációhoz — csak `E2E_SCREENSHOTS=1` esetén, hogy a normál futás ne írjon a dokumentációba. */
export async function captureForDocs(page: Page, name: string): Promise<void> {
  if (!process.env.E2E_SCREENSHOTS) return;
  // Az animációk befejeződése, hogy a kép ne köztes állapotot rögzítsen.
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`) });
}
