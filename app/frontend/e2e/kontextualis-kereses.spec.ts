import { expect, test } from "@playwright/test";
import {
  captureForDocs,
  createFolder,
  deleteFolder,
  registerUser,
  signIn,
  uploadFile,
  waitForTakenAtInRange,
  waitForThumbnails,
} from "./helpers";

/**
 * A kontextuális keresés (14. fejezet) böngészős tesztjei: a korábbi, külön
 * "Keresés" menüpont/oldal helyett minden érintett oldal (Fájlok, Galéria,
 * Filmek) a saját fejlécébe épített, típusspecifikus szűrővel rendelkezik.
 */

test("Fájlok: a fejlécbe épített keresőmező mappát és fájlt is megtalál", async ({ page, request }) => {
  const user = await registerUser(request);
  const folder = await createFolder(request, user, "Kontextus teszt mappa");
  await uploadFile(request, user, folder.id, "jegyzet.txt", "text/plain");

  try {
    await signIn(page, request, user, "/");
    await expect(page.getByRole("heading", { name: "Fájlok", level: 1 })).toBeVisible();

    // A keresőmező alapból egy ikongomb — csak kattintásra nyílik ki, nem külön oldal.
    await page.getByRole("button", { name: "Keresés", exact: true }).click();
    await page.getByPlaceholder("Fájlok és mappák neve…").fill("Kontextus teszt");

    const panel = page.getByRole("listbox", { name: "Keresési találatok" });
    await expect(panel.getByRole("link", { name: "Kontextus teszt mappa" })).toBeVisible();
    await captureForDocs(page, "17-kereses");

    await panel.getByRole("link", { name: "Kontextus teszt mappa" }).click();
    await expect(page.getByRole("heading", { name: "Kontextus teszt mappa", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "jegyzet.txt", exact: true })).toBeVisible();
  } finally {
    await deleteFolder(request, user, folder.id);
  }
});

test("Galéria: felvételi dátumtartomány szerint szűrhető", async ({ page, request }) => {
  const user = await registerUser(request);
  const folder = await createFolder(request, user, "Datumszuro teszt");
  // A "nyaralas-balaton.jpg" fixture EXIF DateTimeOriginal mezője 2024-07-15
  // (lásd generate.mjs); a "hegyek.jpg"-nek nincs EXIF-adata, ezért a szűrő a
  // feltöltés (mai) dátumára esik vissza.
  await uploadFile(request, user, folder.id, "nyaralas-balaton.jpg", "image/jpeg");
  await uploadFile(request, user, folder.id, "hegyek.jpg", "image/jpeg");
  await waitForThumbnails(request, user, folder.id);
  await waitForTakenAtInRange(request, user, "nyaralas-balaton.jpg", "2024-07-01", "2024-07-31");

  try {
    await signIn(page, request, user, "/gallery");
    await expect(page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "hegyek.jpg", exact: true })).toBeVisible();

    await page.getByLabel("Felvétel dátuma, kezdete").fill("2024-07-01");
    await page.getByLabel("Felvétel dátuma, vége").fill("2024-07-31");

    await expect(page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "hegyek.jpg", exact: true })).toBeHidden();
    await captureForDocs(page, "17-galeria-datumszuro");

    await page.getByRole("button", { name: "Szűrők törlése" }).click();
    await expect(page.getByRole("button", { name: "hegyek.jpg", exact: true })).toBeVisible();
  } finally {
    await deleteFolder(request, user, folder.id);
  }
});

test("Filmek: cím szerint szűrhető a könyvtár fejlécéből", async ({ page, request }) => {
  const user = await registerUser(request);
  const folder = await createFolder(request, user, "Cimszuro teszt");
  await uploadFile(request, user, folder.id, "rovid-video.mp4", "video/mp4");
  await uploadFile(request, user, folder.id, "regi-kamera.mov", "video/quicktime");
  await waitForThumbnails(request, user, folder.id);

  try {
    await signIn(page, request, user, "/movies");
    await expect(page.getByRole("heading", { name: "Filmkönyvtár beállítása" })).toBeVisible();
    await page.getByRole("button", { name: "Cimszuro teszt", exact: true }).click();
    await page.getByRole("button", { name: "Filmkönyvtár létrehozása" }).click();

    await page.getByRole("button", { name: "Szkennelés", exact: true }).click();
    await expect(page.getByText(/^Kész:/)).toBeVisible({ timeout: 30_000 });

    // Mindkét cím filenévből származik (nincs valódi OMDb-egyezés), a szűrő ettől
    // függetlenül a `MediaTitle.title` mezőn dolgozik.
    await expect(page.getByRole("button", { name: /rovid-video/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /regi-kamera/i })).toBeVisible();

    await page.getByPlaceholder("Cím…").fill("regi");
    await expect(page.getByRole("button", { name: /regi-kamera/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /rovid-video/i })).toBeHidden();
    await captureForDocs(page, "17-filmek-cimszuro");
  } finally {
    await deleteFolder(request, user, folder.id);
  }
});
