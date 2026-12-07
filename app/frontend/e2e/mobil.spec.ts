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
 * Mobilnézet (FR-17, 11.9 alfejezet): érintőképernyős, keskeny kijelzőn nincs
 * jobb kattintás és egérmutatás, ezért a helyi menünek a mindig látható "⋯"
 * gombbal, a navigációnak pedig a behúzható menüvel kell elérhetőnek lennie.
 */
test("mobil: behúzható menü, érintéssel nyitható helyi menü és információs panel", async ({ page, request }) => {
  const user = await registerUser(request);
  const folder = await createFolder(request, user, "Telefon képek");
  await uploadFile(request, user, folder.id, "nyaralas-balaton.jpg", "image/jpeg");
  await uploadFile(request, user, folder.id, "hegyek.jpg", "image/jpeg");
  await waitForThumbnails(request, user, folder.id);

  try {
    await signIn(page, request, user, `/folders/${folder.id}`);
    await expect(page.getByRole("heading", { name: "Telefon képek", level: 1 })).toBeVisible();

    // Keskeny kijelzőn az állandó oldalsáv rejtett, a menü a felső sáv gombjával nyílik.
    await expect(page.getByRole("navigation", { name: "Fő navigáció" })).toBeHidden();
    await page.getByRole("button", { name: "Menü megnyitása" }).tap();
    const navigation = page.getByRole("navigation", { name: "Fő navigáció" });
    await expect(navigation.getByRole("link", { name: "Galéria" })).toBeVisible();
    await captureForDocs(page, "11-mobil-menu");
    await page.getByRole("button", { name: "Menü bezárása" }).tap();
    await expect(navigation).toBeHidden();

    // A "⋯" gomb érintőképernyőn egérmutatás nélkül is látható és koppintható.
    const menuButton = page.getByRole("button", { name: "Műveletek: nyaralas-balaton.jpg" });
    await expect(menuButton).toBeVisible();
    await menuButton.tap();
    const menu = page.getByRole("menu", { name: "nyaralas-balaton.jpg" });
    await expect(menu).toBeVisible();

    const box = await menu.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width);

    await menu.getByRole("menuitem", { name: /^Információ/ }).tap();
    const panel = page.getByRole("complementary", { name: "Információ" });
    await expect(panel).toContainText("800 × 600");
    await captureForDocs(page, "11-mobil-informacio");
  } finally {
    await deleteFolder(request, user, folder.id);
  }
});
