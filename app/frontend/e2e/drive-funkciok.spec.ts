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
 * A 12. fejezetben elkészült funkciók böngészős tesztjei: megosztás, lomtár,
 * keresés, rendezés, mappaszín, áthelyezés/másolás, többes kijelölés — valódi
 * Chrome böngészőben, a futó rendszer ellen.
 */
test.describe.configure({ mode: "serial" });

let anna: TestUser;
let bela: TestUser;
let annaFolderId: string;

test.beforeAll(async ({ request }) => {
  anna = await registerUser(request);
  bela = await registerUser(request);
  const folder = await createFolder(request, anna, "Közös projekt");
  annaFolderId = folder.id;
  await uploadFile(request, anna, folder.id, "nyaralas-balaton.jpg", "image/jpeg");
  await waitForThumbnails(request, anna, folder.id);
});

test.afterAll(async ({ request }) => {
  await deleteFolder(request, anna, annaFolderId);
});

test("megosztás: felhasználónév alapján, majd a másik fél oldalán megjelenik", async ({ page, request }) => {
  await signIn(page, request, anna, `/folders/${annaFolderId}`);
  await page.getByRole("heading", { name: "Közös projekt", level: 1 }).waitFor();

  // Üres területen jobb kattintás → mappa infó helyett most a fájlon osztunk meg.
  await page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Megosztás/ }).click();

  const dialog = page.getByRole("dialog", { name: "Megosztás" });
  await expect(dialog).toContainText("nyaralas-balaton.jpg");
  await dialog.getByPlaceholder("Felhasználónév vagy e-mail").fill(bela.username);
  await dialog.getByRole("button", { name: "Meghívás" }).click();
  await expect(dialog).toContainText(bela.username);
  await captureForDocs(page, "12-megosztas");
  await dialog.getByRole("button", { name: "Kész" }).click();

  // Béla oldalán: a "Megosztva velem" alatt megjelenik a fájl.
  await signIn(page, request, bela, "/shared");
  await expect(page.getByRole("heading", { name: "Megosztva velem", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "nyaralas-balaton.jpg" })).toBeVisible();
  await expect(page.getByText(anna.username)).toBeVisible();
  await captureForDocs(page, "12-megosztva-velem");
});

test("örökölt jogosultság: mappa megosztásakor a benne lévő fájl is elérhető", async ({ page, request }) => {
  await signIn(page, request, anna, "/");
  const tile = page.getByRole("button", { name: "Közös projekt", exact: true });
  await tile.click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Megosztás/ }).click();

  const dialog = page.getByRole("dialog", { name: "Megosztás" });
  await dialog.getByPlaceholder("Felhasználónév vagy e-mail").fill(bela.username);
  await dialog.getByRole("button", { name: "Meghívás" }).click();
  await expect(dialog).toContainText(bela.username);
  await dialog.getByRole("button", { name: "Kész" }).click();

  // Béla eddig csak a mappán belüli egyetlen fájlt látta közvetlen megosztásból (előző teszt);
  // most a teljes mappát, és azon keresztül a fájlt is örökölt jogosultsággal éri el.
  await signIn(page, request, bela, `/folders/${annaFolderId}`);
  await expect(page.getByRole("heading", { name: "Közös projekt", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "nyaralas-balaton.jpg", exact: true })).toBeVisible();
});

// A keresés böngészős tesztje a 14. fejezetben, a `kontextualis-kereses.spec.ts`
// fájlban készült — a keresőmező már nem külön "Keresés" menüpont/oldal, hanem
// a Fájlok oldal fejlécébe épített lenyíló panel.

test("rendezés: a rendezés menü átrendezi a listát", async ({ page, request }) => {
  const folder = await createFolder(request, anna, "Rendezes UI teszt");
  await uploadFile(request, anna, folder.id, "hegyek.jpg", "image/jpeg");
  await uploadFile(request, anna, folder.id, "tengerpart.jpg", "image/jpeg");
  try {
    await signIn(page, request, anna, `/folders/${folder.id}`);
    const grid = page.locator("section", { hasText: "Fájlok" });
    await expect(grid.getByRole("button").first()).toContainText("hegyek.jpg");

    await page.getByRole("button", { name: "Rendezés", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Név (Z–A)" }).click();
    await expect(grid.getByRole("button").first()).toContainText("tengerpart.jpg");
    await captureForDocs(page, "12-rendezes");
  } finally {
    await deleteFolder(request, anna, folder.id);
  }
});

test("mappaszín: kiválasztás a helyi menüből, az ikon a listában is színes", async ({ page, request }) => {
  const folder = await createFolder(request, anna, "Szines mappa teszt");
  try {
    await signIn(page, request, anna, "/");
    const tile = page.getByRole("button", { name: "Szines mappa teszt", exact: true });
    await tile.click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Mappaszín/ }).click();

    const dialog = page.getByRole("dialog", { name: "Mappaszín" });
    await dialog.getByRole("button", { name: "Türkiz" }).click();
    await captureForDocs(page, "12-mappaszin");

    // A csempén három SVG van (jelölőnégyzet, mappaikon, "⋯" menügomb) — a mappaikon a második.
    await expect(tile.locator("svg").nth(1)).toHaveClass(/text-teal-400/);
  } finally {
    await deleteFolder(request, anna, folder.id);
  }
});

test("áthelyezés: a fájl eltűnik a forrásból és megjelenik a célban", async ({ page, request }) => {
  const source = await createFolder(request, anna, "Athelyezes forras");
  const target = await createFolder(request, anna, "Athelyezes cel");
  await uploadFile(request, anna, source.id, "varos-ejjel.jpg", "image/jpeg");
  try {
    await signIn(page, request, anna, `/folders/${source.id}`);
    await page.getByRole("button", { name: "varos-ejjel.jpg", exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Áthelyezés ide/ }).click();

    // Egyszerre csak egy párbeszédablak lehet nyitva, ezért a szerepkör önmagában egyértelmű —
    // a cím reguláris kifejezéssel történő illesztése az ékezetes címszövegen megbízhatatlannak bizonyult.
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Athelyezes cel", exact: true }).click();
    await captureForDocs(page, "12-athelyezes");
    await dialog.getByRole("button", { name: "Áthelyezés ide" }).click();

    await expect(page.getByRole("button", { name: "varos-ejjel.jpg", exact: true })).toBeHidden();
    await page.goto(`/folders/${target.id}`);
    await expect(page.getByRole("button", { name: "varos-ejjel.jpg", exact: true })).toBeVisible();
  } finally {
    await deleteFolder(request, anna, source.id);
    await deleteFolder(request, anna, target.id);
  }
});

test("húzd-és-dobd: fájl mappacsempére húzva átkerül a mappába", async ({ page, request }) => {
  const parent = await createFolder(request, anna, "Huzas teszt");
  const target = await createFolder(request, anna, "Huzas cel mappa", parent.id);
  await uploadFile(request, anna, parent.id, "hegyek.jpg", "image/jpeg");
  try {
    await signIn(page, request, anna, `/folders/${parent.id}`);
    const fileTile = page.getByRole("button", { name: "hegyek.jpg", exact: true });
    const targetTile = page.getByRole("button", { name: "Huzas cel mappa", exact: true });
    await expect(fileTile).toBeVisible();
    await expect(targetTile).toBeVisible();

    // A `Locator.dragTo()` natív HTML5 húzd-és-dobd szekvenciát indít — a nyers
    // egérgesztusokkal (mouse.move/down/up) végzett kézi próbálkozás Chromium
    // alatt nem indította el a böngésző saját drag-and-drop mechanizmusát.
    await fileTile.dragTo(targetTile);
    await captureForDocs(page, "12-huzd-es-dobd");

    await expect(fileTile).toBeHidden();
    await page.goto(`/folders/${target.id}`);
    await expect(page.getByRole("button", { name: "hegyek.jpg", exact: true })).toBeVisible();
  } finally {
    await deleteFolder(request, anna, parent.id);
  }
});

test("másolás: a másolat a cél mappában jön létre, az eredeti a forrásban megmarad", async ({ page, request }) => {
  const source = await createFolder(request, anna, "Masolas forras UI");
  const target = await createFolder(request, anna, "Masolas cel UI");
  await uploadFile(request, anna, source.id, "tengerpart.jpg", "image/jpeg");
  try {
    await signIn(page, request, anna, `/folders/${source.id}`);
    await page.getByRole("button", { name: "tengerpart.jpg", exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Másolás ide/ }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Masolas cel UI", exact: true }).click();
    await captureForDocs(page, "12-masolas");
    await dialog.getByRole("button", { name: "Másolás ide" }).click();
    await expect(dialog).toBeHidden({ timeout: 10000 });

    // Az eredeti a forrásban marad.
    await expect(page.getByRole("button", { name: "tengerpart.jpg", exact: true })).toBeVisible();

    // A másolat a cél mappában jelenik meg, "(másolat)" jelöléssel.
    await page.goto(`/folders/${target.id}`);
    await expect(page.getByRole("button", { name: "tengerpart (másolat).jpg", exact: true })).toBeVisible();
  } finally {
    await deleteFolder(request, anna, source.id);
    await deleteFolder(request, anna, target.id);
  }
});

test("többes kijelölés: tömeges törlés a kiválasztási eszköztárral", async ({ page, request }) => {
  const folder = await createFolder(request, anna, "Tomeges torles teszt");
  await uploadFile(request, anna, folder.id, "hegyek.jpg", "image/jpeg");
  await uploadFile(request, anna, folder.id, "tengerpart.jpg", "image/jpeg");
  try {
    await signIn(page, request, anna, `/folders/${folder.id}`);
    await page.getByRole("button", { name: "hegyek.jpg", exact: true }).hover();
    await page.getByRole("checkbox", { name: "hegyek.jpg kijelölése" }).click();
    await page.getByRole("checkbox", { name: "tengerpart.jpg kijelölése" }).click();

    const bar = page.getByText("2 kiválasztva");
    await expect(bar).toBeVisible();
    await captureForDocs(page, "12-tobbes-kijeloles");

    await page.getByRole("button", { name: "Törlés", exact: true }).click();
    await page.getByRole("dialog", { name: "Kijelölt elemek törlése" }).getByRole("button", { name: "Lomtárba helyezés" }).click();

    await expect(page.getByRole("button", { name: "hegyek.jpg", exact: true })).toBeHidden();
    await expect(page.getByRole("button", { name: "tengerpart.jpg", exact: true })).toBeHidden();
  } finally {
    await deleteFolder(request, anna, folder.id);
  }
});

test("lomtár: törlés, visszaállítás, végleges törlés", async ({ page, request }) => {
  const folder = await createFolder(request, anna, "Lomtar UI teszt");
  await uploadFile(request, anna, folder.id, "hegyek.jpg", "image/jpeg");
  try {
    await signIn(page, request, anna, `/folders/${folder.id}`);
    await page.getByRole("button", { name: "hegyek.jpg", exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Törlés/ }).click();
    await page.getByRole("dialog", { name: "Fájl törlése" }).getByRole("button", { name: "Lomtárba helyezés" }).click();
    await expect(page.getByRole("button", { name: "hegyek.jpg", exact: true })).toBeHidden();

    await page.getByRole("link", { name: "Lomtár" }).click();
    await expect(page.getByRole("heading", { name: "Lomtár", level: 1 })).toBeVisible();
    const row = page.getByText("hegyek.jpg", { exact: true }).locator("../..");
    await expect(row).toBeVisible();
    await captureForDocs(page, "12-lomtar");

    await row.getByRole("button", { name: "Visszaállítás" }).click();
    await expect(page.getByText("hegyek.jpg", { exact: true })).toBeHidden();

    await page.goto(`/folders/${folder.id}`);
    await expect(page.getByRole("button", { name: "hegyek.jpg", exact: true })).toBeVisible();

    // Végleges törlés: törlés, majd a lomtárban a piros ikon.
    await page.getByRole("button", { name: "hegyek.jpg", exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Törlés/ }).click();
    await page.getByRole("dialog", { name: "Fájl törlése" }).getByRole("button", { name: "Lomtárba helyezés" }).click();
    await page.getByRole("link", { name: "Lomtár" }).click();
    const finalRow = page.getByText("hegyek.jpg", { exact: true }).locator("../..");
    await finalRow.getByRole("button", { name: /^Végleges törlés/ }).click();
    await page.getByRole("dialog", { name: "Végleges törlés" }).getByRole("button", { name: "Végleges törlés" }).click();
    await expect(page.getByText("hegyek.jpg", { exact: true })).toBeHidden();
  } finally {
    await deleteFolder(request, anna, folder.id);
  }
});
