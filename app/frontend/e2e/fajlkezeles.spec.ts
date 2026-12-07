import { expect, test } from "@playwright/test";
import {
  captureForDocs,
  createFolder,
  deleteFolder,
  registerUser,
  signIn,
  uploadFile,
  waitForThumbnails,
  type TestUser,
} from "./helpers";

/**
 * A modern felület böngészős tesztjei (11.9 alfejezet): alkalmazáskeret,
 * helyi menü, információs panel, átnevezés, törlés, médianézegető, videólejátszó,
 * galéria és sötét téma — valódi Chrome böngészőben, a futó rendszer ellen.
 *
 * A tesztek sorrendben futnak és közös adatokon dolgoznak (az átnevezés és a
 * törlés hatását a későbbi tesztek is látják), ahogy egy valódi felhasználó is.
 */
test.describe.configure({ mode: "serial" });

let user: TestUser;
let photoFolderId: string;
let documentsFolderId: string;

const PHOTOS: [string, string][] = [
  ["nyaralas-balaton.jpg", "image/jpeg"],
  ["tengerpart.jpg", "image/jpeg"],
  ["hegyek.jpg", "image/jpeg"],
  ["varos-ejjel.jpg", "image/jpeg"],
  ["rovid-video.mp4", "video/mp4"],
  ["jegyzet.txt", "text/plain"],
];

test.beforeAll(async ({ request }) => {
  user = await registerUser(request);
  photoFolderId = (await createFolder(request, user, "Nyaralás 2024")).id;
  for (const [name, mimeType] of PHOTOS) {
    await uploadFile(request, user, photoFolderId, name, mimeType);
  }
  const archiveId = (await createFolder(request, user, "Régi mentések")).id;
  await uploadFile(request, user, archiveId, "tengerpart.jpg", "image/jpeg");
  documentsFolderId = (await createFolder(request, user, "Dokumentumok")).id;
  await waitForThumbnails(request, user, photoFolderId);
});

test.afterAll(async ({ request }) => {
  await deleteFolder(request, user, photoFolderId);
  await deleteFolder(request, user, documentsFolderId);
});

test("bejelentkezés űrlappal, az oldalsáv jelzi az aktív oldalt", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Üdv újra" })).toBeVisible();
  await captureForDocs(page, "11-bejelentkezes");

  await page.getByLabel("E-mail cím").fill(user.email);
  await page.getByLabel("Jelszó").fill(user.password);
  await page.getByRole("button", { name: "Bejelentkezés" }).click();

  await expect(page.getByRole("heading", { name: "Fájlok", level: 1 })).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Fő navigáció" });
  await expect(navigation.getByRole("link", { name: "Fájlok" })).toHaveAttribute("aria-current", "page");

  await navigation.getByRole("link", { name: "Galéria" }).click();
  await expect(page.getByRole("heading", { name: "Galéria", level: 1 })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "Galéria" })).toHaveAttribute("aria-current", "page");
});

test("fájlböngésző: a mappák és a fájlok külön szakaszban jelennek meg", async ({ page, request }) => {
  await signIn(page, request, user, "/");
  await expect(page.getByRole("heading", { name: "Mappák" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nyaralás 2024", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Nyaralás 2024", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Nyaralás 2024", level: 1 })).toBeVisible();
  await expect(page.getByText("0 mappa · 6 fájl")).toBeVisible();
  await expect(page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true })).toBeVisible();
  await captureForDocs(page, "11-fajlbongeszo");
});

test("helyi menü: tartalom, billentyűzetes kezelés, a nézetablakon belül marad", async ({ page, request }) => {
  await signIn(page, request, user, `/folders/${photoFolderId}`);
  const tile = page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true });
  await expect(tile).toBeVisible();

  await tile.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "nyaralas-balaton.jpg" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText([
    /^Megnyitás/,
    /^Letöltés/,
    /^Átnevezés/,
    /^Áthelyezés ide/,
    /^Másolás ide/,
    /^Megosztás/,
    /^Információ/,
    /^Törlés/,
  ]);
  await captureForDocs(page, "11-helyi-menu");

  // Nyitáskor az első menüpont kap fókuszt, a nyilak a menüpontok között léptetnek.
  await expect(menu.getByRole("menuitem", { name: /^Megnyitás/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: /^Letöltés/ })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("menuitem", { name: /^Törlés/ })).toBeFocused();

  // Escape-re bezárul, és a fókusz visszakerül a fájlra.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(tile).toBeFocused();

  // A képernyő jobb alsó sarkában nyitott menü nem lóghat ki a nézetből.
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("A nézetablak mérete nem ismert.");
  await page.mouse.click(viewport.width - 4, viewport.height - 4, { button: "right" });
  const backgroundMenu = page.getByRole("menu", { name: "Nyaralás 2024" });
  await expect(backgroundMenu.getByRole("menuitem", { name: /^Új mappa/ })).toBeVisible();
  const box = await backgroundMenu.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  await page.keyboard.press("Escape");
});

test("információs panel: kép EXIF-adatokkal", async ({ page, request }) => {
  await signIn(page, request, user, `/folders/${photoFolderId}`);
  await page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Információ/ }).click();

  const panel = page.getByRole("complementary", { name: "Információ" });
  await expect(panel).toContainText("JPG-kép");
  await expect(panel).toContainText(".jpg");
  await expect(panel).toContainText("image/jpeg");
  await expect(panel).toContainText("800 × 600");
  await expect(panel).toContainText("Canon EOS R6");
  // Az EXIF felvételi idő időzóna nélküli: a böngésző budapesti időzónájától függetlenül 14:32.
  await expect(panel).toContainText("2024. július 15. 14:32");
  await expect(panel.getByRole("link", { name: "Nyaralás 2024" })).toBeVisible();
  await captureForDocs(page, "11-informacios-panel");

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("információs panel: videó technikai adatai", async ({ page, request }) => {
  await signIn(page, request, user, `/folders/${photoFolderId}`);
  const tile = page.getByRole("button", { name: "rovid-video.mp4", exact: true });
  await tile.focus();
  await page.keyboard.press("i");

  const panel = page.getByRole("complementary", { name: "Információ" });
  await expect(panel).toContainText("MP4-videó");
  await expect(panel).toContainText("0:02");
  await expect(panel).toContainText("640 × 360");
  await expect(panel).toContainText("25 fps");
  await expect(panel).toContainText("h264");
  await expect(panel).toContainText("aac");
});

test("átnevezés F2-vel: csak az alapnév van kijelölve, a kiterjesztés megmarad", async ({ page, request }) => {
  await signIn(page, request, user, `/folders/${photoFolderId}`);
  const tile = page.getByRole("button", { name: "tengerpart.jpg", exact: true });
  await tile.focus();
  await page.keyboard.press("F2");

  const dialog = page.getByRole("dialog", { name: "Fájl átnevezése" });
  await expect(dialog.getByLabel("Új név")).toBeFocused();
  await page.keyboard.type("strand");
  await expect(dialog.getByLabel("Új név")).toHaveValue("strand.jpg");
  await page.keyboard.press("Enter");

  await expect(page.getByRole("button", { name: "strand.jpg", exact: true })).toBeVisible();
  await expect(page.getByText("Átnevezve: „strand.jpg”")).toBeVisible();
});

test("fájl törlése: megerősítés, a fókusz a Mégse gombon", async ({ page, request }) => {
  await signIn(page, request, user, `/folders/${photoFolderId}`);
  const tile = page.getByRole("button", { name: "jegyzet.txt", exact: true });
  await tile.click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Törlés/ }).click();

  const dialog = page.getByRole("dialog", { name: "Fájl törlése" });
  await expect(dialog).toContainText("jegyzet.txt");
  await expect(dialog.getByRole("button", { name: "Mégse" })).toBeFocused();
  await captureForDocs(page, "11-torles-megerosites");

  await dialog.getByRole("button", { name: "Lomtárba helyezés" }).click();
  await expect(tile).toBeHidden();
  await expect(page.getByText("„jegyzet.txt” a lomtárba került")).toBeVisible();

  // Újratöltés után sem jelenik meg: a törlés a szerveren is megtörtént.
  await page.reload();
  await expect(page.getByRole("button", { name: "strand.jpg", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "jegyzet.txt", exact: true })).toHaveCount(0);
});

test("mappa törlése: a megerősítő ablak összesíti a tartalmat", async ({ page, request }) => {
  await signIn(page, request, user, "/");
  const folder = page.getByRole("button", { name: "Régi mentések", exact: true });
  await folder.click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Törlés/ }).click();

  const dialog = page.getByRole("dialog", { name: "Mappa törlése" });
  await expect(dialog).toContainText("1 fájl");
  await expect(dialog).toContainText("0 almappa");
  await captureForDocs(page, "11-mappa-torles");

  await dialog.getByRole("button", { name: "Lomtárba helyezés" }).click();
  await expect(folder).toBeHidden();
  await expect(page.getByText("„Régi mentések” a lomtárba került")).toBeVisible();
});

test("médianézegető: nagyítás, lapozás, bélyegképsáv, törlés", async ({ page, request }) => {
  await signIn(page, request, user, `/folders/${photoFolderId}`);
  await page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true }).click();

  const viewer = page.getByRole("dialog", { name: "Nézegető: nyaralas-balaton.jpg" });
  await expect(viewer.getByRole("img", { name: "nyaralas-balaton.jpg" })).toBeVisible();
  await expect(viewer).toContainText("2 / 5");
  const stage = viewer.getByTestId("zoomable-image");
  await expect(stage).toHaveAttribute("data-scale", "1.00");

  await page.keyboard.press("i");
  await expect(viewer.getByRole("complementary", { name: "Információ" })).toContainText("Canon EOS R6");
  await captureForDocs(page, "11-nezegeto");
  await page.keyboard.press("i");

  // Nagyítás gombbal, visszaállítás dupla kattintással, nagyítás görgővel, visszaállítás a 0 billentyűvel.
  await viewer.getByRole("button", { name: "Nagyítás (+)" }).click();
  await expect(stage).toHaveAttribute("data-scale", "1.50");
  await stage.dblclick();
  await expect(stage).toHaveAttribute("data-scale", "1.00");
  const box = await stage.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => Number(await stage.getAttribute("data-scale"))).toBeGreaterThan(1.5);
  await page.keyboard.press("0");
  await expect(stage).toHaveAttribute("data-scale", "1.00");

  // Lapozás a nyilakkal.
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("dialog", { name: "Nézegető: hegyek.jpg" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  const videoViewer = page.getByRole("dialog", { name: "Nézegető: rovid-video.mp4" });
  await expect(videoViewer.locator("video")).toBeVisible();

  // Ugrás a bélyegképsávból, majd törlés a nézegetőből: a nézegető a szomszédos elemre lép.
  await videoViewer.getByRole("button", { name: "5. varos-ejjel.jpg" }).click();
  const lastViewer = page.getByRole("dialog", { name: "Nézegető: varos-ejjel.jpg" });
  await expect(lastViewer).toContainText("5 / 5");
  await page.keyboard.press("Delete");
  await page.getByRole("dialog", { name: "Fájl törlése" }).getByRole("button", { name: "Lomtárba helyezés" }).click();
  const afterDelete = page.getByRole("dialog", { name: "Nézegető: strand.jpg" });
  await expect(afterDelete).toContainText("4 / 4");

  await page.keyboard.press("Escape");
  await expect(afterDelete).toBeHidden();
  await expect(page.getByRole("button", { name: "varos-ejjel.jpg", exact: true })).toHaveCount(0);
});

test("videólejátszó: billentyűparancsok", async ({ page, request }) => {
  await signIn(page, request, user, `/folders/${photoFolderId}`);
  await page.getByRole("button", { name: "rovid-video.mp4", exact: true }).click();
  const video = page.getByRole("dialog", { name: "Nézegető: rovid-video.mp4" }).locator("video");
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);

  const pausedBefore = await video.evaluate((element: HTMLVideoElement) => element.paused);
  await page.keyboard.press("k");
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(!pausedBefore);

  await page.keyboard.press("m");
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.muted)).toBe(true);

  if (!(await video.evaluate((element: HTMLVideoElement) => element.paused))) await page.keyboard.press("k");
  await page.mouse.move(700, 450);
  await captureForDocs(page, "11-videolejatszo");
  await page.keyboard.press("Escape");
});

test("galéria: havi csoportosítás és helyi menü", async ({ page, request }) => {
  await signIn(page, request, user, "/gallery");
  await expect(page.getByRole("heading", { name: "Galéria", level: 1 })).toBeVisible();
  await expect(page.getByText(/^\d+ fénykép$/)).toBeVisible();

  const monthLabel = new Intl.DateTimeFormat("hu-HU", {
    year: "numeric",
    month: "long",
    timeZone: "Europe/Budapest",
  }).format(new Date());
  await expect(page.getByRole("heading", { name: monthLabel })).toBeVisible();

  const tile = page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true });
  await tile.click({ button: "right" });
  await expect(page.getByRole("menu", { name: "nyaralas-balaton.jpg" })).toBeVisible();
  await page.keyboard.press("Escape");
  await captureForDocs(page, "11-galeria");
});

test("sötét téma: a design-tokenek a rendszerbeállítást követik", async ({ page, request }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await signIn(page, request, user, `/folders/${photoFolderId}`);
  await expect(page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true })).toBeVisible();

  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).toBe("rgb(9, 9, 11)");
  await captureForDocs(page, "11-sotet-tema");
});
