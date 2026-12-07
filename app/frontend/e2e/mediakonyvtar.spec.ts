import { expect, test } from "@playwright/test";
import {
  captureForDocs,
  createFolder,
  deleteFolder,
  registerUser,
  signIn,
  uploadFile,
  waitForThumbnails,
} from "./helpers";

/**
 * A 10. fejezetben készült filmkönyvtár böngészős tesztje (11.9 alfejezet):
 * mappa kijelölése a mappaválasztóval, szkennelés, adatlap és lejátszás az új
 * médianézegetőben. A tesztvideó neve nem filmcím, így a valódi
 * OMDb-szolgáltatás felé legfeljebb egy kérés megy, és a cím besorolatlan marad.
 */
test("filmkönyvtár: mappa kijelölése, szkennelés, adatlap és lejátszás a nézegetőben", async ({ page, request }) => {
  const user = await registerUser(request);
  const folder = await createFolder(request, user, "Filmek teszt");
  await uploadFile(request, user, folder.id, "rovid-video.mp4", "video/mp4");
  await waitForThumbnails(request, user, folder.id);

  try {
    await signIn(page, request, user, "/movies");
    await expect(page.getByRole("heading", { name: "Filmkönyvtár beállítása" })).toBeVisible();

    await page.getByRole("button", { name: "Filmek teszt", exact: true }).click();
    await expect(page.getByText(/Kiválasztva: Filmek teszt/)).toBeVisible();
    await page.getByRole("button", { name: "Filmkönyvtár létrehozása" }).click();

    await page.getByRole("button", { name: "Szkennelés", exact: true }).click();
    await expect(page.getByText(/^Kész:/)).toBeVisible({ timeout: 30_000 });
    await captureForDocs(page, "10-filmkonyvtar");

    await page.getByRole("button", { name: /rovid-video/ }).last().click();
    await expect(page.getByRole("heading", { name: "rovid-video", level: 2 })).toBeVisible();
    await expect(page.getByText("nincs metaadat")).toBeVisible();

    // A filmadatlap a 11. fejezetben bevezetett közös médianézegetőben játssza le a fájlt.
    await page.getByRole("button", { name: "Lejátszás", exact: true }).click();
    const viewer = page.getByRole("dialog", { name: "Nézegető: rovid-video.mp4" });
    await expect(viewer.locator("video")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(page.getByRole("heading", { name: "rovid-video", level: 2 })).toBeVisible();
  } finally {
    await deleteFolder(request, user, folder.id);
  }
});

/**
 * Megosztott mappa filmkönyvtárként (10.10 alfejezet, kiegészítés): a
 * médiakönyvtár a megosztás bevezetése (12. fejezet) után egy vele megosztott
 * mappát is elfogad — ehhez a mappaválasztónak is el kell tudnia navigálni a
 * "Megosztva velem" tartalomhoz, nem csak a saját gyökérmappákhoz.
 */
test("filmkönyvtár: megosztott mappa is kijelölhető könyvtárnak", async ({ page, request }) => {
  const anna = await registerUser(request);
  const bela = await registerUser(request);
  const folder = await createFolder(request, anna, "Anna filmjei");
  await uploadFile(request, anna, folder.id, "rovid-video.mp4", "video/mp4");
  await waitForThumbnails(request, anna, folder.id);

  try {
    await signIn(page, request, anna, "/");
    await page.getByRole("button", { name: "Anna filmjei", exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Megosztás/ }).click();
    const shareDialog = page.getByRole("dialog", { name: "Megosztás" });
    await shareDialog.getByPlaceholder("Felhasználónév vagy e-mail").fill(bela.username);
    await shareDialog.getByRole("button", { name: "Meghívás" }).click();
    await expect(shareDialog).toContainText(bela.username);
    await shareDialog.getByRole("button", { name: "Kész" }).click();

    await signIn(page, request, bela, "/movies");
    await expect(page.getByRole("heading", { name: "Filmkönyvtár beállítása" })).toBeVisible();

    // Saját mappája nincs Bélának, a mappaválasztó "Saját mappák" füle üres —
    // a "Megosztva velem" fülre váltva viszont megjelenik Anna megosztott mappája.
    await page.getByRole("tab", { name: "Megosztva velem" }).click();
    await page.getByRole("button", { name: "Anna filmjei", exact: true }).click();
    await expect(page.getByText(/Kiválasztva: Anna filmjei/)).toBeVisible();
    await captureForDocs(page, "10-megosztott-filmkonyvtar");

    await page.getByRole("button", { name: "Filmkönyvtár létrehozása" }).click();
    // Létrehozás után a nézet a beállító panelről a könyvtár-böngészőre vált (még üres tartalommal).
    await expect(page.getByText("Ez a könyvtár még üres. Indíts egy szkennelést a tartalom indexeléséhez.")).toBeVisible();

    // Vissza a kezelő nézetre: a könyvtár a megosztott mappa nevével és a tételszámmal szerepel.
    await page.getByRole("button", { name: "Könyvtárak", exact: true }).click();
    await expect(page.getByText(/Anna filmjei · 0 tétel/)).toBeVisible();
  } finally {
    await deleteFolder(request, anna, folder.id);
  }
});
