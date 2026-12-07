import { expect, test } from "@playwright/test";
import {
  captureForDocs,
  createFolder,
  deleteFolder,
  registerUser,
  signIn,
  uploadFile,
  type TestUser,
} from "./helpers";

/**
 * Univerzális lejátszás böngészős tesztje (13. fejezet): egy
 * valóban böngészőkompatibilis kodekű, de csak "rossz" tárolóba (.mov)
 * csomagolt, illetve egy ténylegesen inkompatibilis kodekű (.avi) videó is
 * lejátszhatóvá válik, előbbi gyors átcsomagolással, utóbbi teljes
 * újrakódolással — az `Átalakítás lejátszáshoz…` állapoton keresztül.
 */
test.describe.configure({ mode: "serial" });

let user: TestUser;

test.beforeAll(async ({ request }) => {
  user = await registerUser(request);
});

test("univerzális lejátszás: inkompatibilis kodekű videó is lejátszhatóvá válik", async ({ page, request }) => {
  const folder = await createFolder(request, user, "Univerzalis lejatszas teszt");
  await uploadFile(request, user, folder.id, "retro-video-nagy.avi", "video/x-msvideo");
  try {
    await signIn(page, request, user, `/folders/${folder.id}`);
    await page.getByRole("button", { name: "retro-video-nagy.avi", exact: true }).click();

    const viewer = page.getByRole("dialog", { name: "Nézegető: retro-video-nagy.avi" });
    // A tesztfájl kifejezetten elég nagy ahhoz, hogy a teljes újrakódolás néhány
    // másodpercig ténylegesen tartson — így az állapot megbízhatóan elkapható,
    // nem csak egy villanásnyi átmenet.
    await expect(viewer.getByRole("status", { name: "Átalakítás lejátszáshoz…" })).toBeVisible();
    await captureForDocs(page, "13-univerzalis-lejatszas-atalakitas");

    const video = viewer.locator("video");
    await expect(video).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await captureForDocs(page, "13-univerzalis-lejatszas-kesz");
  } finally {
    await deleteFolder(request, user, folder.id);
  }
});

test("univerzális lejátszás: olvashatatlan fájlnál hibaüzenet és letöltési lehetőség", async ({ page, request }) => {
  const folder = await createFolder(request, user, "Serult video teszt");
  await uploadFile(request, user, folder.id, "jegyzet.txt", "video/x-flv");
  try {
    await signIn(page, request, user, `/folders/${folder.id}`);
    await page.getByRole("button", { name: "jegyzet.txt", exact: true }).click();

    const viewer = page.getByRole("dialog", { name: "Nézegető: jegyzet.txt" });
    await expect(viewer.getByRole("alert")).toContainText("nem játszható le a böngészőben", { timeout: 20_000 });
    await expect(viewer.getByRole("button", { name: "Fájl letöltése" })).toBeVisible();
    await captureForDocs(page, "13-univerzalis-lejatszas-hiba");
  } finally {
    await deleteFolder(request, user, folder.id);
  }
});
