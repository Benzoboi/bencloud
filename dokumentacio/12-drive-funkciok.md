# 12. Drive-szerű fájlkezelés: megosztás, lomtár, keresés és rendezés

## 12.1 Áttekintés és lefedett követelmények

A 11. fejezet a felület megjelenését és a fájlműveletek elérhetőségét tette modernné, a mögöttes fájlkezelési modell azonban lényegében változatlan maradt a 8. fejezet óta: egyfelhasználós, jóindulatú tárolóként működött. A hasonló megoldások (2. fejezet) ismételt áttekintése és a napi használat egyaránt ugyanazt a hiányt mutatta – egy modern, több felhasználó között is használt felhőalapú fájlkezelőtől (pl. Google Drive) elvárt néhány alapfunkció hiányzott:

- A megosztás (FR-5) mappaszinten nem terjedt ki a mappa tartalmára – egy megosztott mappa üresen tátongott volna a másik fél számára.
- A törlés azonnali és végleges volt, lomtár nélkül.
- A felületről sem áthelyezni, sem másolni, sem egyszerre több elemet kijelölni nem lehetett.
- Nem volt sem keresés, sem rendezés, sem vizuális mappa-megkülönböztetés.

Ezekből született a 3. fejezetben rögzített FR-33–FR-39 követelménycsoport, amelynek megvalósítását ez a fejezet dokumentálja.

| Azon. | Követelmény | Megvalósítja |
|---|---|---|
| FR-33 | Áthelyezés és másolás a felületen, fájlokra is kiterjesztve | `MoveCopyDialog`, `FilesService.copy`, `FoldersService.copy`, `copy-name.ts` |
| FR-34 | Többes kijelölés, tömeges letöltés/áthelyezés/törlés | `useSelection`, `SelectionBar` |
| FR-35 | Lomtár: visszaállítható törlés, végleges törlés | `TrashView`, `TrashController`, `trash`/`restore`/`purge` |
| FR-36 | Keresés a saját és a megosztott tartalmak között | `SearchService`, `FileSearchBox` (a felület elhelyezését a 14. fejezet alakította át) |
| FR-37 | Rendezés név, létrehozás ideje és méret szerint | `FolderBrowser` rendezés-menü, `BrowseQueryDto` |
| FR-38 | Mappaszín | `FolderColorDialog`, `FolderColor` enum |
| FR-39 | Öröklődő jogosultság és „Megosztva velem” nézet | `PermissionsService.hasInheritedAccess`, `ShareDialog`, `SharedWithMe` |

A munka a korábbi fejezetekhez képest jóval mélyebben érinti a backendet: a jogosultság-ellenőrzés egy architekturális hiányossága (12.2 alfejezet) és a törlés adatmodellje (12.5 alfejezet) egyaránt módosult. A frontend a 11. fejezetben lerakott alapokra – design-tokenek, `ContextMenu`, `DialogShell`, `useEntryActions`, `FolderPicker` – épül, azokat bővíti, nem cseréli le.

![A fájlböngésző a rendezés-menüvel és a többes kijelöléssel](kepek/12-rendezes.png)

## 12.2 Megosztás: öröklődő jogosultság és „Megosztva velem”

### Egy régóta fennálló architekturális hiányosság

A megosztás (FR-5) eredeti megvalósítása – a megosztási végpontok és a 8. fejezetben bevezetett `ResourceAccessGuard` – kizárólag *közvetlen* megosztást ismert: a `Permission` tábla egy adott fájlra vagy mappára szólt, és a jogosultság-ellenőrzés csak azt a pontos sort kereste. Ez azt jelentette, hogy egy megosztott mappa **tartalma** – a benne lévő fájlok és almappák – a mappa tulajdonosán kívül senki más számára nem volt elérhető, hiszen azokra a fájlokra soha nem jött létre külön `Permission`-sor. A jelenség a 11. fejezet írásakor még nem tűnt fel (a megosztás akkor még nem volt a felületről elérhető), a Drive-szerű funkciók megtervezésekor viszont – a hasonló megoldások viselkedésének áttekintésekor – azonnal nyilvánvalóvá vált: a Google Drive-ban egy megosztott mappa a teljes tartalmával együtt elérhető.

A javítás a jogosultság-ellenőrzés architektúráját két rétegre bontja ([permissions.service.ts](../app/backend/src/permissions/permissions.service.ts)):

- **`hasAccess`** (privát): kizárólag a közvetlen `Permission`-sort nézi, öröklés nélkül.
- **`hasInheritedAccess`** (privát): egyetlen, felfelé haladó rekurzív CTE-vel megkeresi, van-e jogosultság a mappa bármelyik felmenőjéhez.
- **`hasFolderAccess`/`hasFileAccess`** (publikus): a tulajdonjogot, a közvetlen és az örökölt jogosultságot együtt döntik el, és **ez az egyetlen belépési pont**, amelyet minden hívó – a `ResourceAccessGuard`, valamint a `FilesService`/`FoldersService` azon pontjai, ahol a cél-erőforrás a kérés törzséből érkezik (áthelyezés, másolás, mappa-létrehozás) – használ.

```
WITH RECURSIVE ancestors AS (
  SELECT id, "parentId" FROM "Folder" WHERE id = startFolderId
  UNION ALL
  SELECT f.id, f."parentId" FROM "Folder" f INNER JOIN ancestors a ON f.id = a."parentId"
)
SELECT p."accessLevel" FROM "Permission" p
WHERE p."userId" = userId AND p."resourceType" = 'FOLDER' AND p."resourceId" IN (SELECT id FROM ancestors)
```

A folyamatot egy fájl megnyitásának példáján a [jogosultsag-oroklodes.mmd](diagrams/jogosultsag-oroklodes.mmd) diagram mutatja: Béla nem rendelkezik közvetlen jogosultsággal a fájlon, de a tartalmazó mappa (vagy annak bármely felmenője) EDIT jogosultsága örökölve érvényes rá is.

Ezt a réteget a `ResourceAccessGuard` ([resource-access.guard.ts](../app/backend/src/permissions/guards/resource-access.guard.ts)) mostantól tisztán delegálja: a korábbi, közvetlen `Permission`-lekérdezést végző kód helyett egyetlen sorban hívja a megfelelő `hasFolderAccess`/`hasFileAccess` metódust.

### Megosztás a felületen

![Megosztás-párbeszéd felhasználónév-kereséssel](kepek/12-megosztas.png)

A `ShareDialog` ([ShareDialog.tsx](../app/frontend/src/components/ShareDialog.tsx)) a helyi menü „Megosztás…” pontjából nyílik – ez a menüpont tudatosan **csak a tulajdonosnak** jelenik meg (`useEntryActions`, 12.3 alfejezet), mert a megosztások kezelése kizárólag az ő döntése lehet, még akkor is, ha valaki más EDIT jogosultsággal rendelkezik az erőforráshoz. Ezt a szervert oldalon a `PermissionsService.assertOwner` privát metódus kényszeríti ki minden `grant`/`revoke`/`listGrants` hívásnál – a `PermissionsController` ([permissions.controller.ts](../app/backend/src/permissions/permissions.controller.ts)) tudatosan nem a `ResourceAccessGuard`-ot használja, mert az a VIEW/EDIT jogosultsággal rendelkező társ-szerkesztőket is beengedné.

A célfelhasználót a párbeszéd nem azonosítóval, hanem felhasználónévvel vagy e-mail címmel kéri be, egy 250 ms-mal késleltetett (debounce-olt) autocomplete-mezőn keresztül. Ehhez egy új, csak a bejelentkezett felhasználóknak elérhető végpont készült: `GET /users/lookup` ([users.service.ts](../app/backend/src/users/users.service.ts)). Ez tudatosan nem az admin-only `GET /users` szűkített változata, hanem egy önálló lekérdezés, amely – a névtöredék felhasználónévre/e-mailre illesztése után – csak a találatok azonosítóját és felhasználónevét adja vissza (legfeljebb nyolcat, a hívót kihagyva), sem e-mail címet, sem szerepkört: egy sima jogosultsággal rendelkező felhasználó ne tudja ezen keresztül feltérképezni a rendszer felhasználóit.

A megosztás felhasználónév/e-mail alapú azonosítása és az `upsert`-alapú `grant` (12.2 alfejezet) miatt egy már megosztott felhasználó szintjének módosítása (Megtekintő ↔ Szerkesztő) ugyanazon a hívásláncon keresztül történik, mint az új megosztás – nincs külön „szint módosítása” végpont.

### „Megosztva velem”

![Megosztva velem nézet](kepek/12-megosztva-velem.png)

A `SharedWithMe` nézet ([SharedWithMe.tsx](../app/frontend/src/components/SharedWithMe.tsx), `/shared` útvonal) kizárólag a **közvetlenül** megosztott mappákat és fájlokat sorolja fel, tulajdonos és jogosultsági szint feltüntetésével. Egy megosztott mappa tartalma tudatosan nem itt, hanem a mappa megnyitása után, a megszokott fájlböngészőben jelenik meg – az öröklődő jogosultság (12.2 alfejezet fent) miatt ez már önmagában helyesen működik, ugyanazokkal a műveletekkel, amelyekhez a felhasználónak ténylegesen joga van.

## 12.3 Áthelyezés és másolás

### Egy közös párbeszédablak, két végpont

A helyi menü két új pontot kapott – „Áthelyezés ide…” és „Másolás ide…” ([useEntryActions.tsx](../app/frontend/src/components/files/useEntryActions.tsx)) –, mindkettő a `MoveCopyDialog` ([MoveCopyDialog.tsx](../app/frontend/src/components/MoveCopyDialog.tsx)) komponenst nyitja meg, csak eltérő módban. A célmappa-választáshoz a médiakönyvtár kijelöléséhez (10.7 alfejezet) már elkészült `FolderPicker` komponens került újrafelhasználásra, hogy a mappaválasztás felülete egységes maradjon az egész alkalmazásban.

| Művelet | Fájlnál | Mappánál |
|---|---|---|
| Áthelyezés | `PATCH /files/:id { folderId }` | `PATCH /folders/:id { parentId }` |
| Másolás | `POST /files/:id/copy { folderId }` | `POST /folders/:id/copy { parentId }` |

Az áthelyezés a meglévő, 8. fejezetben létrehozott `PATCH` végpontokra épül – ez korábban is létezett a backendben, csak a felületről nem volt elérhető (11.11 alfejezet korlátozása). A jogosultság-ellenőrzés itt szándékos: a cél mappára EDIT szükséges, és mivel a cél mappa azonosítója a kérés *törzséből* érkezik, nem az URL-ből, a `ResourceAccessGuard` deklaratív `@RequireAccess`-e ezt nem tudja lefedni – ezért a `FilesService`/`FoldersService` a cél mappánál közvetlenül a `PermissionsService.hasFolderAccess`-t hívja (`assertFolderEditAccess`). Ez ugyanaz a réteg, amely a 12.2 alfejezetben leírt öröklődő jogosultságot is figyelembe veszi.

### Másolás: fizikai duplikálás, a másoló felhasználó lesz a tulajdonos

A másolás ([FilesService.copy](../app/backend/src/files/files.service.ts)) a forrás fájl bájtjait ténylegesen megkettőzi a tároló szintjén (`StorageService.write` + `createReadStream`), önálló, a forrástól független `File` rekordot hozva létre, saját tárolási kulccsal. A másolat **mindig a hívó felhasználó** tulajdonába kerül, akkor is, ha a forrás egy megosztott fájl – ugyanaz a viselkedés, mint a Google Drive-ban: egy megosztott fájl saját fiókba másolt példánya a másoló felhasználóé lesz, nem marad az eredeti tulajdonosé. A miniatűrt és a hangsáv-adatokat a kód nem másolja közvetlenül, hanem a feltöltéshez hasonlóan újra előállíttatja a `MediaService`-szel – ez kevesebb egyedi esetet igényel, mint a lemezen lévő miniatűr fájl párhuzamos másolása.

A mappa másolása ([FoldersService.copySubtree](../app/backend/src/folders/folders.service.ts)) rekurzív: a teljes részfát – beágyazott almappákkal és fájlokkal együtt – átmásolja. **Dokumentált egyszerűsítés:** ez a művelet szinkron módon, a HTTP-kérésen belül fut, nem háttérfolyamatként, mint a médiakönyvtár szkennelése (10.4 alfejezet). Egy otthoni szerver méretskáláján (NFR-6) ez elfogadható; egy nagyon nagy, több száz fájlos mappa másolása ennek megfelelően hosszabb ideig tarthat, ameddig a kérés válaszra vár (12.11 alfejezet).

### A másolat elnevezése

A `buildCopyName` ([copy-name.ts](../app/backend/src/common/copy-name.ts)) tiszta függvény a Windows Intézőéhez hasonló mintát követ: „Cím.jpg” → „Cím (másolat).jpg”, egy már meglévő másolatból „Cím (másolat).jpg” → „Cím (másolat 2).jpg”, és így tovább – a kiterjesztés mindvégig a névhez tapad, sosem a „(másolat N)” jelölés mögé kerül. Csak a mappa-másolás legfelső, most létrehozott mappája kapja ezt a jelölést; a beágyazott elemek az eredeti nevüket őrzik.

![Célmappa-választás másoláshoz](kepek/12-masolas.png)

### Húzd-és-dobd áthelyezés

A helyi menüs „Áthelyezés ide…” mellett a fájlok és mappák egy második, közvetlenebb módon is áthelyezhetők: a csempéjüket egy másik mappa csempéjére húzva. Ez ugyanazt a képességet (FR-33) adja egy második, gyorsabb felületi affordanciaként – a megerősítő párbeszédablakos út a billentyűzettel/képernyőolvasóval dolgozók számára is elérhető marad, a húzás ennek nem helyettesítője, hanem kiegészítése.

A megvalósítás tudatosan nem hoz létre új végpontot: az `EntryTile` ([EntryTile.tsx](../app/frontend/src/components/EntryTile.tsx)) minden csempét húzhatóvá tesz (`draggable`), a mappa-csempéket pedig ejtési célponttá is teszi. A `FolderBrowser` ([FolderBrowser.tsx](../app/frontend/src/components/FolderBrowser.tsx)) ejtéskor pontosan ugyanazt a `PATCH /files/:id`/`PATCH /folders/:id` hívást indítja, mint a `MoveCopyDialog` – a húzás tehát csak egy alternatív módja ugyanannak a célmappa-kiválasztásnak, nem egy párhuzamos, duplikált logika.

Néhány tervezési döntés:

- **A kijelölés is húzható.** Ha a húzott csempe már része egy aktív többes kijelölésnek (12.4 alfejezet), a teljes kijelölés mozdul, nem csak az egy megfogott elem – ugyanaz a viselkedés, mint a Google Drive-ban.
- **A mappák maguk sem célpontjai önmaguknak.** Húzás közben a kliens leellenőrzi, hogy a húzott elemek között nincs-e maga a célmappa, és ilyenkor nem engedi az ejtést (nincs kiemelés, nincs `preventDefault()`). A ciklikus áthelyezés (egy mappa a saját, mélyebben fekvő almappájába) elleni védelem ugyanakkor tudatosan **nem** duplikálódik a kliensen – ahogy a párbeszédablakos áthelyezésnél is, ezt a szerver `assertNotCyclic` ellenőrzése dönti el, a kliens csak a hibaüzenetet jeleníti meg.
- **A mappaút (breadcrumb) is ejtési célpont.** A mappán belül böngészve a fejlécben látható „Fájlok” gyökér-hivatkozás és minden felmenő mappa neve is elfogadja az ejtést – így egy mélyen fekvő fájl egyetlen húzással feljebb, akár egészen a gyökérbe helyezhető, anélkül hogy előbb oda kellene navigálni. Fájlt a gyökérre húzva a kliens nem engedi az ejtést (fájl sosem élhet mappa nélkül, ugyanaz a szabály, mint a `MoveCopyDialog`-nál).
- **Nem ütközik a fájlfeltöltéssel.** A mappa nézete már eddig is ejtési célpont volt a gépről húzott fájlok feltöltéséhez (11.7 alfejezet), egy `dragDepth` számlálóval jelezve az állapotot. A két mechanizmus a `dataTransfer.types` tartalma alapján válik szét: egy OS-szintű fájlhúzás mindig tartalmazza a `"Files"` típust, egy belső csempe-húzás soha – a feltöltési ejtési zóna ezt már eddig is ellenőrizte (`hasDraggedFiles`), így a két viselkedés változtatás nélkül, természetesen megfér egymás mellett.

![Húzd-és-dobd áthelyezés eredménye](kepek/12-huzd-es-dobd.png)

## 12.4 Többes kijelölés

A `useSelection` hook ([useSelection.ts](../app/frontend/src/components/files/useSelection.ts)) egy egyszerű azonosító-halmazt (`Set<string>`) tart karban, amelyet a fájlböngésző és a galéria is ugyanígy használ. Az egyes csempéken (`EntryTile`, `GalleryTile`) egy jelölőnégyzet jelenik meg – hoverre, vagy már aktív kijelölés esetén mindig –, amelyre kattintva az elem a kijelöléshez adódik, a normál kattintás (megnyitás) viselkedése nélkül (`event.stopPropagation()`). Mappaváltáskor a kijelölés explicit `clear()`-t kap, mert a halmaz nem tudja magától eldönteni, hogy egy korábban kijelölt azonosító még érvényes-e az új listában.

![Többes kijelölés a kijelölési eszköztárral](kepek/12-tobbes-kijeloles.png)

Legalább egy kijelölt elemnél megjelenik a `SelectionBar` ([SelectionBar.tsx](../app/frontend/src/components/SelectionBar.tsx)), amely három tömeges műveletet kínál: letöltés, áthelyezés, törlés. **Dokumentált egyszerűsítés:** ehhez nincs dedikált „bulk” végpont – a kliens a már meglévő, egyesével hívott végpontokat indítja el egyszerre `Promise.allSettled`-del, majd egyetlen összesítő visszajelzést ad („3 elem áthelyezve”, esetleg „1 elem áthelyezése sikertelen”), ugyanaz a minta, mint a 11. fejezetben a többfájlos feltöltésnél. A tömeges letöltés mappákra nem értelmezett (nincs zip-csomagolás); ha a kijelölés mappát is tartalmaz, a felület erről tájékoztatja a felhasználót, és csak a fájlokat tölti le.

## 12.5 Lomtár

### Adatmodell: `deletedAt`, nem `remove()`

A törlés korábban (8. fejezet) azonnali és végleges volt: a `File`/`Folder` sor és a hozzá tartozó fizikai tartalom egy lépésben eltűnt. A `deletedAt DateTime?` mező bevezetésével (migráció: `20260914101659_sharing_trash_color`) a törlés két lépésre bomlik – **lomtárba helyezés** (`deletedAt` beállítása) és **végleges törlés** (a korábbi, fizikai törlést végző logika, most `purge` néven). A `DELETE /files/:id` és a `DELETE /folders/:id` végpontok mostantól lomtárba helyeznek; a végleges törléshez egy új végpont készült (`DELETE /files/:id/permanent`, `DELETE /folders/:id/permanent`), amely **csak már lomtárban lévő** elemre engedélyezett – egy aktív elem közvetlen végleges törlése `409 Conflict`-tal elutasításra kerül, hogy a véletlen, visszavonhatatlan törlés elé mindig a lomtár kerüljön köztes lépésként.

Minden listázó lekérdezés (`listMine`, `listRoot`, `listContents`, keresés, szkennelés) kiegészült a `deletedAt: null` feltétellel – egy lomtárban lévő elem a normál böngészésben nem jelenik meg. A médiakönyvtár listázásából ez a szűrés kezdetben kimaradt, így egy lomtárba helyezett film továbbra is megjelent a Filmek között; ez a dolgozat ellenőrzésekor derült ki. A javítás ([media-library.service.ts](../app/backend/src/media-library/media-library.service.ts)) óta egy film csak aktív fájllal, egy sorozat csak legalább egy aktív epizóddal látszik; a cím-rekord megmarad, így a fájl visszaállításakor a cím is visszatér.

### Kaszkád mappáknál: `COALESCE`, nem feltétel nélküli felülírás

Egy mappa lomtárba helyezésekor a teljes részfa (almappák és fájlok) `deletedAt`-et kap, rekurzív CTE-vel:

```sql
UPDATE "Folder" SET "deletedAt" = COALESCE("deletedAt", NOW()) WHERE id IN (SELECT id FROM subtree)
```

A `COALESCE` tudatos választás: ha egy beágyazott fájlt korábban, önállóan már lomtárba helyeztek, a mappa törlése nem írja felül a törlési időbélyegét egy későbbire – csak azok az elemek kapják az új időpontot, amelyek eddig aktívak voltak. Enélkül egy önállóan törölt fájl a 30 napos megőrzési ablaka (12.11 alfejezet) tévesen újraindulna minden alkalommal, amikor a tartalmazó mappát is törlik.

### Visszaállítás: felfelé és lefelé is kaszkádol

A visszaállítás ([FilesService.restore](../app/backend/src/files/files.service.ts), [FoldersService.restore](../app/backend/src/folders/folders.service.ts)) két irányban kaszkádol:

- **Lefelé** – a mappa teljes részfáját (almappák, fájlok) visszaállítja.
- **Felfelé** – az összes felmenőt is visszaállítja, feltétel nélkül.

A felfelé irányuló kaszkád szükséges: ha csak a kiválasztott elemet állítanánk vissza, de a tartalmazó mappalánc valamelyik tagja lomtárban maradna, a fájl technikailag „aktív” lenne, mégis elérhetetlen a normál böngészésben – a mappalánc egy rejtett tagja miatt sosem jutnánk el hozzá. Fájl visszaállításakor ez a fájl összes felmenőjére vonatkozik; mappa visszaállításakor a mappa saját felmenőire.

### A lomtár nézete: csak a legfelső elemek

![Lomtár nézet visszaállítás gombbal](kepek/12-lomtar.png)

A `GET /trash` ([TrashController](../app/backend/src/trash/trash.controller.ts) → `FoldersService.listTrash`) tudatosan **csak** azokat a mappákat/fájlokat listázza, amelyeknek a szülője *nincs* lomtárban – egy törölt mappa belsejét nem listázza külön sorokként, ahogy a Google Drive lomtára is csak a kifejezetten törölt legfelső elemeket mutatja, nem minden beágyazott fájlt egyenként. A `TrashView` ([TrashView.tsx](../app/frontend/src/components/TrashView.tsx)) minden sorhoz „Visszaállítás” és „Végleges törlés” gombot ad, utóbbi megerősítő ablakkal; a „Lomtár ürítése” a lista összes elemét egyszerre véglegesíti (`DELETE /trash`).

A `TrashController.empty` tudatosan nem egy dedikált, tömeges SQL-törlést hív, hanem a listázott elemekre egyenként a már létező `purge()`-öt – ez biztosítja, hogy a fizikai tárolóból (eredeti fájl, miniatűr, borító, hangsáv-variánsok) semmi ne maradjon árván, ugyanazzal a takarítási logikával, mint egyetlen elem végleges törlésekor.

### A médianézegető saját törlés-párbeszéde: egy elfelejtett hely

A `MediaViewer` ([MediaViewer.tsx](../app/frontend/src/components/MediaViewer.tsx)) a 11. fejezetben saját, önálló törlés-megerősítő ablakot kapott (a helyi menütől függetlenül, mert a nézegetőből induló törlésnek a szomszédos fájlra kell lépnie, 11.6 alfejezet). Ez a párbeszéd ugyanazt a `DELETE /files/:id` végpontot hívta, mint a helyi menü – a lomtár bevezetése után tehát a **viselkedése** helyesen lomtárba helyezésre változott, a **szövege** viszont változatlanul „véglegesen törlődik. Ez a művelet nem vonható vissza” maradt, és a gomb felirata is „Végleges törlés” volt. Ezt a 12.9 alfejezetben leírt böngészős teszt futtatása tárta fel (12.10 alfejezet): a nézegetőből indított törlés után a lomtárban ellenőrzött fájl valóban ott volt, de a megjelenő szöveg félrevezető volt. A javítás a `useEntryActions`-ban már helyesen szereplő szöveget és gombfeliratot („…a lomtárba kerül. Onnan később visszaállítható, vagy véglegesen törölhető”, „Lomtárba helyezés”) a nézegető saját párbeszédébe is átvezette.

## 12.6 Mappaszín

A `FolderColor` séma-enum (`BLUE`, `GREEN`, `RED`, `YELLOW`, `PURPLE`, `PINK`, `ORANGE`, `TEAL`) rögzített, nem szabad hex-értékű palettát ad a mappákhoz – így egy mappaszín mindig érvényes, ellenőrizhető érték, nem egy tetszőleges, esetleg a design-rendszerhez nem illeszkedő szín. A helyi menü „Mappaszín…” pontja a `FolderColorDialog` nyolc színmintát felsoroló ablakát nyitja meg; a kiválasztás a mappa `PATCH` végpontján keresztül, a már meglévő átnevezés/áthelyezés mintáját követve frissül.

![Mappaszín-választó a helyi menüből](kepek/12-mappaszin.png)

A frontend `FOLDER_COLORS` ([types.ts](../app/frontend/src/lib/types.ts)) táblázata egy helyen tartja a szín-paletta megjelenítési adatait (Tailwind-osztály a mintához és a mappaikonhoz, magyar felirat) – a `folderIconColorClass` segédfüggvényt minden mappát megjelenítő komponens (fájlböngésző, lomtár, keresés, „Megosztva velem”) egységesen használja, `null` szín esetén az alapértelmezett borostyánsárga ikonra esve vissza.

## 12.7 Rendezés

A fájlböngésző fejlécében megjelenő „Rendezés” menü ([FolderBrowser.tsx](../app/frontend/src/components/FolderBrowser.tsx)) hat lehetőséget kínál: név szerint növekvő/csökkenő, létrehozás ideje szerint legújabb/legrégebbi elöl, méret szerint legnagyobb/legkisebb elöl. A választást a `BrowseQueryDto` ([browse-query.dto.ts](../app/backend/src/common/browse-query.dto.ts)) `sortBy`/`sortDir` paraméterei viszik a szerverre, amely a Prisma `orderBy` záradékába fordítja őket – a rendezés tehát adatbázis-szinten, nem a kliensen történik, ami a lapozással (NFR-6) együtt is helyesen működik.

**Dokumentált egyszerűsítés:** a mappáknak nincs `sizeBytes` mezőjük (a méret a bennük lévő fájlok összesítése lenne, ami minden listázáskor egy további részfa-bejárást igényelne), ezért méret szerinti rendezés kérésekor a `folderOrderBy` privát metódus névre esik vissza a mappáknál – a fájlok listája ettől függetlenül helyesen rendeződik méret szerint.

A `BrowseQueryDto` alapértelmezése a név szerinti sorrend. Mivel a Galéria (`GET /files?type=image`) ugyanezt a DTO-t használja, ez csendben elrontotta a havi csoportosítását, amely a feltöltési idő szerint csökkenő sorrendre épül (11. fejezet). A hibát a dolgozat ellenőrzése tárta fel; a Galéria ([MediaLibraryGrid.tsx](../app/frontend/src/components/MediaLibraryGrid.tsx)) azóta kifejezetten ezt a sorrendet kéri.

## 12.8 Keresés

A `GET /search?q=` ([search.service.ts](../app/backend/src/search/search.service.ts)) fájlnév-töredék alapján, kis-nagybetű érzéketlenül keres, mappákra és fájlokra bontva. Ez a végpont változatlan azóta is – a felületi elhelyezése viszont nem: eredetileg egy önálló `/search` oldal és egy hozzá tartozó, a navigációban mindig látható „Keresés” menüpont jelenítette meg a találatokat, ugyanazzal a helyi menüvel és médianézegetővel, mint a fájlböngésző. A használat során ez idegennek hatott a többi oldal saját böngészési logikája mellett: a felhasználó jelzése alapján a 14. fejezetben a keresőmező a Fájlok oldal fejlécébe épített, lenyíló panellé alakult át, és a Galéria/Filmek oldalak saját, típusspecifikus szűrőket kaptak a globális keresés helyett – a részletek a 14. fejezetben olvashatók.

**Dokumentált hatókör-korlátozás (változatlan a 14. fejezet után is):** a keresés a felhasználó saját fájljaira/mappáira, valamint a *közvetlenül* megosztott elemekre terjed ki – egy megosztott mappa mélyebb tartalmában névre kereséssel egyelőre nem lehet találni, mert az egy tetszőlegesen mély, minden megosztott mappafára kiterjedő bejárást igényelne minden egyes kereséskor. Ehhez a mappát meg kell nyitni, ahol a hozzáférés az öröklődő jogosultság (12.2 alfejezet) miatt már helyesen működik.

## 12.9 Tesztelés

### Unit tesztek

A funkció egyetlen, tisztán logikai, külső függőségtől mentes darabja a másolat-elnevezés: [copy-name.spec.ts](../app/backend/src/common/copy-name.spec.ts), 7 teszt – kiterjesztés nélküli név, ponttal kezdődő (rejtett) fájl, már egyszer, illetve többször másolt fájl helyes számozása, valamint az, hogy a kiterjesztés mindig a „(másolat N)” jelölés előtt marad. A többi új logika (jogosultság-öröklés, kaszkádoló törlés/visszaállítás, keresés, rendezés) elválaszthatatlanul az adatbázishoz kötött, ezért ezeket a lenti, végponttól végpontig tartó API-tesztek fedik le – ugyanaz a döntés, mint a médiakönyvtár szkennelésénél (10.8 alfejezet). A backend teljes, 6 tesztcsomagból álló, 62 tesztből álló készlete (11.9 alfejezet is idézi) hibátlanul lefut.

### API-tesztek a futó rendszeren

Egy `curl`-alapú integrációs teszt két, egymást soha nem ismerő felhasználóval (Anna, Béla) igazolja a jogosultság-öröklést, a megosztást és a többi funkció adatbázis-szintű viselkedését, a valódi Docker-összeállítás ellen:

| Csoport | Ellenőrzött viselkedés | Eredmény |
|---|---|---|
| Megosztás és öröklődő jogosultság | Kívülálló nem éri el sem a mappát, sem a benne (két szinttel lejjebb) lévő fájlt; megosztás után igen, örökölt jogosultsággal is; VIEW nem elég törléshez; a megosztást csak a tulajdonos kezelheti; EDIT-tel almappa hozható létre a megosztott fán belül; a „Megosztva velem” lista helyes; visszavonás után a hozzáférés megszűnik | ✅ 10/10 |
| Felhasználó-kereső | Megtalálja a keresett felhasználót, a hívót magát nem adja vissza | ✅ 2/2 |
| Lomtár | Törlés után eltűnik a mappából és megjelenik a lomtárban; visszaállítás után fordítva; lomtárban lévő elem nem törölhető véglegesen a köztes lépés nélkül; véglegesen törölt fájl nem kérhető le; mappa törlésekor csak a mappa jelenik meg a lomtárban, a benne lévő fájl nem külön; mappa visszaállításakor a fájl is visszaáll; a lomtár ürítése után minden elem véglegesen elérhetetlen | ✅ 10/10 |
| Másolás | Helyes névadás; a másolat mérete megegyezik az eredetiével; az eredeti megmarad; a másolat a cél mappában van; mappamásolatnál a teljes tartalom (fájlok, almappa) az eredeti nevekkel másolódik | ✅ 6/6 |
| Rendezés | Név szerint növekvő/csökkenő, létrehozás ideje szerint | ✅ 3/3 |
| Keresés | Névtöredékkel, kis-nagybetű érzéketlenül; kívülálló nem talál rá nem megosztott tartalomra; megosztás után igen | ✅ 3/3 |
| Mappaszín | Beállítás, érvénytelen érték elutasítása, törlés (`null`-ra állítás) | ✅ 3/3 |
| **Összesen** | | **✅ 37/37** |

### Böngészős (Playwright) tesztek

A funkciócsoport tesztje ([drive-funkciok.spec.ts](../app/frontend/e2e/drive-funkciok.spec.ts)) két valódi böngésző-munkamenetet vált (Anna és Béla), és a teljes felületen keresztül járja végig mind a hét funkciót – az áthelyezést a párbeszédablakos és a húzd-és-dobd változatában is:

| Teszt | Eredmény |
|---|---|
| Megosztás – felhasználónév alapján, majd a másik fél oldalán megjelenik | ✅ |
| Örökölt jogosultság – mappa megosztásakor a benne lévő fájl is elérhető | ✅ |
| Rendezés – a rendezés menü átrendezi a listát | ✅ |
| Mappaszín – kiválasztás a helyi menüből, az ikon a listában is színes | ✅ |
| Áthelyezés – a fájl eltűnik a forrásból és megjelenik a célban | ✅ |
| Húzd-és-dobd – fájl mappacsempére húzva átkerül a mappába | ✅ |
| Másolás – a másolat a cél mappában jön létre, az eredeti a forrásban megmarad | ✅ |
| Többes kijelölés – tömeges törlés a kiválasztási eszköztárral | ✅ |
| Lomtár – törlés, visszaállítás, végleges törlés | ✅ |
| **Összesen** | **✅ 9/9** |

A keresés böngészős tesztje a felület 14. fejezetbeli átalakítása után a `kontextualis-kereses.spec.ts` fájlba költözött, ezért itt már nem szerepel – lásd 14.4 alfejezet. Ez a 9 teszt a korábbi és a későbbi fejezetek összes böngészős tesztjével együtt, egyetlen közös, mind a 29 tesztet egymás után lefuttató menetben is hibátlanul lefut (16. fejezet) – ez a legszigorúbb próba, mert az egymást követő fejezetek tesztjei ugyanazon a kódon, ugyanazokkal a tesztfelhasználókkal osztozó adatbázison futnak végig.

## 12.10 Fejlesztés közben feltárt problémák

- **A hiányzó `ownerId` a fájl-DTO-ban.** A „Megosztás” menüpontot csak a tulajdonosnak szabad megjelenítenie (12.2 alfejezet), ehhez viszont a frontendnek tudnia kell, ki a fájl tulajdonosa – a `FileSummaryDto` ezt korábban nem tartalmazta, mert eddig minden listázott fájl a bejelentkezett felhasználóé volt. A megosztás bevezetése után ez már nem igaz (egy megosztott fájl más listájában is megjelenik), így a mezőt pótolni kellett a szerializálóban és minden Prisma `select`-ben, amely fájlokat ad vissza (`files.service.ts`, `folders.service.ts`, `search.service.ts`, `permissions.service.ts`) – a TypeScript fordító ezeket a hiányzó mezőket egyesével, egymás után jelezte, ahogy az első hibát kijavítva a következő előkerült.
- **A médianézegető elfelejtett törlés-szövege** (12.5 alfejezet). A lomtár bevezetése a `DELETE /files/:id` viselkedését megváltoztatta, de a `MediaViewer` saját, a helyi menütől független törlés-párbeszéde – amely ugyanazt a végpontot hívja – megőrizte a régi, „véglegesen törlődik” szövegét és „Végleges törlés” gombfeliratát. A hibát egy böngészős teszt tárta fel: a nézegetőből indított törlés után a dialógus szövege és a tényleges (visszaállítható) viselkedés ellentmondott egymásnak.
- **Elavult tesztelvárások a 11. fejezet tesztkészletében.** A helyi menü tartalmának pontos listáját ellenőrző teszt ([fajlkezeles.spec.ts](../app/frontend/e2e/fajlkezeles.spec.ts)) és két törlés-megerősítést ellenőrző teszt a régi menüpont-listával, illetve a régi „Végleges törlés” gombfelirattal és „törölve” toast-szöveggel számolt. A Drive-funkciók új menüpontjai („Áthelyezés ide…”, „Másolás ide…”, „Megosztás…”) és a lomtár-szöveg bevezetése után ezeket frissíteni kellett – jó példa arra, hogy egy korábbi fejezet tesztkészlete a későbbi fejezetek során is karbantartást igényel, nem csak az adott fejezet lezárásakor „kész”.
- **Toast-üzenet és lomtársor közötti szöveg-ütközés a böngészős tesztben.** A lomtár tesztje kezdetben `page.getByText("hegyek.jpg")`-vel próbálta megtalálni a lomtár-sort – ez viszont a képernyő jobb alsó sarkában még látható, korábbi művelet visszajelző toast-üzenetére (`„hegyek.jpg” a lomtárba került`) is illeszkedett, mert az is tartalmazza a fájlnevet részkifejezésként. A Playwright „strict mode violation” hibával jelezte a kétértelmű illesztést. A javítás a sortalálathoz mindenütt a pontos egyezést kérő `{ exact: true }` opciót használja.
- **Rossz DOM-szint a lomtár-sor lokátoránál.** Ugyanez a teszt a sor szövegétől egyetlen szülő-lépéssel (`.locator("..")`) próbálta elérni a „Visszaállítás” gombot – a `TrashView` DOM-szerkezetében azonban a fájlnév egy belső `<div class="min-w-0 flex-1">` csomópontban van, a gombok pedig ennek testvérei, a *külső* sor-elemben. Az egy szinttel feljebb lépő lokátor ezért soha nem talált gombot, és a teszt a teljes 60 másodperces időkorlátig várakozott, mielőtt hibával leállt. A javítás két szinttel feljebb lép (`.locator("../..")`), a tényleges DOM-hierarchiának megfelelően.
- **A nginx állott upstream-kapcsolata.** Minden backend/frontend konténer újraépítése után – ahogy a korábbi fejezetekben is – az nginxet újra kellett indítani (`docker compose restart nginx`), különben az `/api/*` kérések a régi konténer-IP-re irányultak. Ez nem az alkalmazás, hanem a fejlesztői környezet sajátossága (15. fejezet), de a hibakeresés minden újraépítés után újra megjelent, amíg a lépés rutinná nem vált.
- **Kézi egérgesztusokkal nem szimulálható a natív HTML5 húzd-és-dobd.** A húzd-és-dobd áthelyezés tesztjéhez eredetileg egy kézzel vezérelt `mouse.move`/`mouse.down`/`mouse.move`/`mouse.up` szekvenciával próbáltam a húzás közepén – az ejtési célpont kiemelt állapotában – is képernyőképet készíteni. Chromium alatt ez a szekvencia nem indította el a böngésző natív `dragstart`/`dragover` eseménysorát (a cél csempe `data-drop-target` attribútuma mindvégig hiányzott), miközben a Playwright beépített `Locator.dragTo()` metódusa megbízhatóan működött. A végleges teszt ezért `dragTo()`-t használ, a húzás közbeni állapotról készült képernyőkép terve pedig elmaradt – a dokumentációs kép a sikeres áthelyezés utáni állapotot mutatja.
- **Időnként elbukó megosztás-teszt – versenyhelyzet a teszt segédfüggvényében.** A „megosztás” böngészős teszt időnként azzal bukott el, hogy Béla „Megosztva velem” listája üres volt. Ezt sokáig a fejlesztői gép terhelésének tulajdonítottuk, mert közvetlen `curl`-teszttel a megosztás mindig helyesen működött. A dolgozat ellenőrzésekor derült ki a valódi ok: a teszt `signIn` segédfüggvénye ([helpers.ts](../app/frontend/e2e/helpers.ts)) a `/login` oldalon írta be az új felhasználó refresh tokenjét, ahol az `AuthProvider` ezzel párhuzamosan az *előző* felhasználó munkamenetét állította vissza. Ha ez a frissítés később végzett, a rotált tokennel felülírta az újat, és a teszt csendben az előző felhasználóként (Annaként) folytatódott. A javítás a tokent egy azonos originű, de az alkalmazás kódját nem futtató címen (`/favicon.ico`) írja be; azóta a teljes böngészős készlet stabilan lefut.

## 12.11 Korlátozások

- **Nincs nyilvános megosztási link.** A követelményspecifikáció FR-6 pontja (lejárati idővel és/vagy jelszóval védett link) ebben a körben szándékosan nem került megvalósításra – a felhasználó a jelenlegi FR-5/FR-39 szerint kizárólag más, regisztrált felhasználóval oszthat meg tartalmat.
- **A keresés nem száll le megosztott mappák mélyére** (12.8 alfejezet).
- **A mappa-másolás szinkron** (12.3 alfejezet) – egy nagyon nagy mappa másolása a kérés teljes idejére blokkolja a választ, nincs háttérfolyamat és folyamatjelzés, mint a médiakönyvtár szkennelésénél.
- **A tömeges műveleteknek nincs dedikált backend-végpontjuk** (12.4 alfejezet) – a kliens a meglévő, egyesével hívható végpontokat indítja el egyszerre; nagyon sok (több száz) egyszerre kijelölt elemnél ez ugyanannyi párhuzamos HTTP-kérést jelent.
- **A lomtár nem takarítja magát automatikusan.** A felület szövege 30 napos megőrzést ígér, de nincs időzített háttérfolyamat, amely a lejárt elemeket ténylegesen véglegesen törölné – ez továbbfejlesztési lehetőség (17. fejezet).
- **A mappaszín nem öröklődik.** Egy almappa nem veszi át a szülő mappa színét; minden mappa színe önállóan állítható.
- **A húzd-és-dobd áthelyezés a fájlböngészőre korlátozódik** (12.3 alfejezet). A Galéria nézet nem mutat mappákat, így ott nincs értelmes ejtési célpont; a keresőpanel (14. fejezet) és a Lomtár nézet egyelőre nem kötött be a húzás-kezelésbe, ott csak a helyi menüs áthelyezés érhető el.
- **A böngészős tesztek nem törlik a létrehozott felhasználókat** (11.11 alfejezet korlátozása ezután is fennáll) – a Drive-funkciók tesztje további két tesztfelhasználót (`e2e-ui-…`) hoz létre minden futtatáskor.

## 12.12 Következő lépés

A 13. fejezet a rendszer médialejátszási és feltöltési korlátait oldja fel: a böngésző számára natívan nem támogatott videoformátumok automatikus, igény szerinti átalakítását, valamint a nagy (több tíz gigabájtos) fájlok feltöltésének megbízható kiszolgálását. A 14. fejezet a keresés felületi elhelyezését alakítja kontextuálissá – az itt (12.8 alfejezet) megismert `SearchService` a Fájlok fejlécébe épített lenyíló panellé, a Galéria és a Filmek/Sorozatok pedig saját, típusspecifikus szűrőkké alakul. A 15. fejezet a teljes rendszer konténerizációját (Docker Compose, nginx reverse proxy) mutatja be összefüggően, beleértve az ebben és a korábbi fejezetekben feltárt, a konténerizációs környezethez köthető jelenségeket (nginx állott upstream-kapcsolata, Windows-os porttartomány-foglalás). A 16. fejezet a tesztelési stratégiát foglalja össze, amelyben a 10–14. fejezetben bevezetett három szint – unit tesztek, mock-szerveres/API-integrációs tesztek, böngészős tesztek – egységes képet ad a rendszer minőségbiztosításáról.
