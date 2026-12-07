# 10. Médiakönyvtár és külső metaadat-integráció

## 10.1 Áttekintés és lefedett követelmények

A 9. fejezetben elkészült Filmek oldal a felhasználó *összes* videóját listázta, a videóból generált képkockát 2:3-as poszterként, alatta a fájlnevet és a fájlméretet mutatva. A használat során két hiányosság vált nyilvánvalóvá: egy `The.Matrix.1999.1080p.BluRay.x264.mkv` nevű csempe nem ad moziszerű böngészési élményt, és a felhasználó a filmjeit jellemzően egyetlen dedikált mappában tartja, nem az összes videója között elszórva. Ebből született a 3. fejezetben rögzített új követelménycsoport (FR-21–FR-26), amelynek megvalósítását ez a fejezet dokumentálja.

A megoldás alapelve: **a médiakönyvtár nem tárol, hanem indexel.** A filmek és sorozatok ugyanúgy a `Folder`/`File` hierarchiában élnek, ugyanazzal a feltöltéssel és `StorageService`-szel (8. fejezet), mint bármely más fájl. A könyvtár egy meglévő mappa *fölé* épített nézet – ez a Plex és a Jellyfin „library root + metadata agent” mintája, amelyet a 2. fejezet referenciaként elemzett. Ennek gyakorlati következménye, hogy egy könyvtár törlése kizárólag az indexet szünteti meg; a mappa és a benne lévő fájlok érintetlenek maradnak.

| Azon. | Követelmény | Megvalósítja |
|---|---|---|
| FR-21 | Mappa kijelölése film- vagy sorozatkönyvtárként | `MediaLibraryService.create`, `LibrarySetupPanel`, `FolderPicker` |
| FR-22 | Filmek és évad/epizód szerkezet felismerése fájlnév alapján | `filename-parser.ts`, `ScannerService` |
| FR-23 | Borító és leíró adatok letöltése, helyi tárolása | `OmdbClient`, `ScannerService.cachePoster` |
| FR-24 | Hibás felismerés kézi javítása | `MediaLibraryService.rematch`, `RematchDialog` |
| FR-25 | Borítós, moziszerű felület adatlappal és epizódlistával | `MediaLibraryBrowser`, `TitleDetailModal` |
| FR-26 | A külső metaadat-lekérés opcionális | `OmdbClient.isConfigured`, `GET /metadata/status` |

A backend oldalon egy új `MediaLibraryModule` ([media-library/](../app/backend/src/media-library/)) fogja össze a funkciót, négy jól elkülönülő felelősséggel: a **fájlnév-elemző** tiszta függvényekből áll és semmilyen függősége nincs; az **`OmdbClient`** az egyetlen komponens, amely a külvilággal kommunikál; a **`ScannerService`** a háttérben futó szkennelést vezérli; a **`MediaLibraryService`** pedig a könyvtárak és címek kezelését, valamint a tulajdonosi jogosultság-ellenőrzést végzi. A frontend oldalon a `/movies` és az új `/series` oldal ugyanazt a `MediaLibraryBrowser` komponenst használja, eltérő `kind` paraméterrel.

## 10.2 Fájlnév-alapú felismerés

A szkennelés nem támaszkodhat a videófájlokba ágyazott metaadatokra: a felhasználó tetszőleges forrásból származó fájlokat tölt fel, amelyekben a konténer-szintű címke jellemzően hiányzik vagy megbízhatatlan. Az egyetlen, a gyakorlatban következetes információforrás a **fájlnév** – ezért a felismerés, a Plex és a Jellyfin megoldásaihoz hasonlóan, heurisztikus fájlnév-elemzésre épül ([filename-parser.ts](../app/backend/src/media-library/filename-parser.ts)).

Az elemzés első lépése a normalizálás: a kiterjesztés levágása, a szögletes zárójeles kiadói jelölések (pl. `[YTS.MX]`) eltávolítása, majd a pont, aláhúzás és plusz elválasztók szóközzé alakítása. Ezt követően a cím végén blokkban álló kiadási jelölőket (felbontás, forrás, kodek, hangformátum, nyelv – pl. `1080p`, `BluRay`, `x264`, `DTS`) vágja le: az első ilyen token megjelenésekor minden további tokent elvet, mert a kiadási konvenció szerint ezek után már biztosan nem következik címrész.

### Filmek: az utolsó évszám szabálya

A naiv megközelítés az első évszámnak látszó négyjegyű számot tekintené megjelenési évnek. Ez hibás, mert a cím maga is tartalmazhat ilyen számot:

```typescript
export function parseMovieName(fileName: string): ParsedMovieName {
  const normalized = normalizeSeparators(stripExtension(fileName));
  const matches = [...normalized.matchAll(YEAR_PATTERN)];
  const lastMatch = matches.length > 0 ? matches[matches.length - 1] : null;

  if (lastMatch?.index !== undefined) {
    const beforeYear = normalized.slice(0, lastMatch.index);
    const title = tidyTitle(stripReleaseTagsSafe(beforeYear));
    if (title.length > 0) {
      return { title, year: lastMatch[0] };
    }
  }
  return { title: tidyTitle(stripReleaseTagsSafe(normalized)), year: null };
}
```

A `Blade Runner 2049 2017 2160p` névben az első illeszkedés (2049) a cím része, a második (2017) a megjelenési év. Mivel a konvenció szerint az évszám mindig a cím *után* áll, az **utolsó** illeszkedés választása ezt az esetet helyesen kezeli. Ha az évszám előtt nem marad cím – a `2012.2009.720p` fájlnévnél az utolsó illeszkedés 2009, előtte a „2012” áll –, a függvény ezt is helyesen bontja; ha pedig a teljes név egyetlen évszám, azt címként kezeli.

### Egy regresszió és tanulsága: „Rocky 5”

Az első változatban a kiadási jelölők listája a puszta számjegyeket (`5`, `1`, `7`) is tartalmazta, hogy a hangcsatorna-jelölések (`DD5.1`, `DTS 7.1`) a pont-csere után szétesett darabjai is kiszűrődjenek. Ez a `Rocky 5 1080p` névből `Rocky` címet csinált – a sorozatszám kiadási jelölőnek minősült. A javítás a problémát a forrásánál kezeli: a hangcsatorna-mintát még a pont-csere *előtt*, egyetlen reguláris kifejezéssel távolítja el, a puszta számjegyek pedig kikerültek a jelölők közül:

```typescript
.replace(/[1-8]\.[0-2](?![0-9])/g, ' ')
```

A `[1-8]` karakterosztály és a lezáró negatív előretekintés védi az évszámokat: a `2018.2160p` részletre nem illeszkedik, mert a `8.2` után számjegy következik. Az esetet regressziós unit teszt rögzíti (10.8 alfejezet).

Egy további biztonsági háló (`stripReleaseTagsSafe`) azt az esetet kezeli, amikor a cím maga egy jelölőnek látszó szóval kezdődik (pl. „Dual Survival”): ha a szűrés az egész szöveget elvinné, a szűretlen szöveget adja vissza. Egy fölösleges tokent tartalmazó cím még kereshető, egy üres cím nem.

### Sorozatok: epizód-jelölés

A `parseEpisodeName` három elterjedt formátumot ismer fel, prioritási sorrendben: `S01E02` (egy- vagy kétjegyű évaddal), a kiírt `Season 2 Episode 5`, illetve a `3x07` forma. Az utóbbi mintánál a `\b` szóhatárok nem díszítő elemek: nélkülük az `1920x1080` felbontás-jelölés is epizódnak minősülne. A sorozatcímből a függvény az indulási évszámot is levágja (`Doctor.Who.2005.S01E01` → „Doctor Who”), mert az OMDb sorozat-keresésénél a puszta cím adja a megbízhatóbb találatot. Ha a névben nincs felismerhető epizód-jelölés, a függvény `null`-t ad, és a szkennelő a fájlt besorolatlanként számolja.

A heurisztika természetéből adódóan nem lehet hibátlan; a tévesen felismert címek javítására szolgál a kézi újrapárosítás (10.6 alfejezet).

## 10.3 A metaadat-forrás és az adatvédelmi kompromisszum

### A szolgáltatás megválasztása

Két nyílt, ingyenesen használható filmadatbázis-API jött szóba:

| Szempont | OMDb | TMDB |
|---|---|---|
| Hozzáférés | Ingyenes kulcs, napi 1000 kérés | Ingyenes kulcs, bőkezűbb korlát |
| Adatforrás | IMDb-alapú | Közösségi adatbázis |
| Magyar nyelvű leírás | Nincs | Van (`language=hu-HU`) |
| Fekvő háttérkép | Nincs, csak álló poszter | Van (`backdrop_path`) |
| Sorozat-támogatás | Van (évad- és epizódlekérdezés) | Van |

A választás az **OMDb**-re esett. Ennek két következménye van, amelyeket a tervezésnek kezelnie kellett. Az egyik, hogy nincs fekvő háttérkép: a kiemelt sáv hátterét ezért a *saját*, videóból generált képkockánk adja (10.7 alfejezet). A másik, hogy a leírások angol nyelvűek: a felület magyar marad, az adatlap szövege angol – ez vállalt korlátozás (10.11 alfejezet).

### Feszültség az NFR-2 követelménnyel

A dolgozat egész premisszája, hogy a felhasználó adatai nem hagyják el az otthoni infrastruktúrát (NFR-2). Egy külső API hívása ezzel **tudatos feszültségben** áll, amelyet nem elkenni kell, hanem dokumentált döntésként kezelni. A megoldás három, egymást kiegészítő elemből áll.

1. **Adattakarékosság.** A szolgáltatás felé kizárólag a fájlnévből kinyert cím és évszám kerül ki – soha nem a fájl, nem a teljes fájllista és nem felhasználói azonosító.
2. **Helyi gyorsítótár.** A borítót a rendszer egyszer letölti, és a `StorageService` új `posters` névterébe menti. A könyvtár későbbi böngészése így egyetlen külső kérést sem generál, és a szolgáltató nem látja, ki mit és mikor néz. A borítót a saját backend szolgálja ki (`GET /media-titles/:id/poster`), ugyanazzal a query-paraméteres token-átadással, mint a miniatűröket (9. fejezet).
3. **Opcionalitás.** `OMDB_API_KEY` hiányában az `OmdbClient.isConfigured()` hamis, minden lekérdezés `null`-t ad hálózati kérés nélkül, és a könyvtár a fájlnevekből indexel. Az NFR-2 szövege szerint nincs *kötelező* külső függőség – az opcionalitás tehát nem kibúvó, hanem pontosan az, ami a követelményt teljesíti. Ezt az FR-26 önálló, ellenőrizhető követelményként is rögzíti.

### Hibaszemantika: „nincs találat” kontra „nem használható”

Az `OmdbClient` ([omdb.client.ts](../app/backend/src/media-library/omdb.client.ts)) egyetlen belépési ponton (`request`) kezeli az összes hívást, és tudatosan megkülönböztet két esetet (rövidítve):

```typescript
if (response.status === 401) {
  throw new ServiceUnavailableException('Az OMDb API-kulcs érvénytelen vagy nincs aktiválva.');
}
const data = (await response.json()) as OmdbRawResponse;
if (data.Response === 'True') {
  return data;
}
if (/limit reached/i.test(data.Error ?? '')) {
  throw new ServiceUnavailableException('Az OMDb napi kérés-limitje elfogyott. …');
}
return null; // "nincs találat": a fájl besorolatlan marad, a szkennelés folytatódik
```

A különbségtétel lényege: ha a napi kvóta kimerülése `null`-t adna, a szkennelés folytatódna, és minden hátralévő fájlt tévesen „nem található” állapotba tenne. Kivételként viszont megszakítja a szkennelést, amely `FAILED` állapotba kerül, érthető hibaüzenettel. Az OMDb minden hiányzó mezőt a szó szerinti `"N/A"` karakterlánccal jelöl; a kliens ezeket egységesen `null`-ra képezi le, így a rendszer többi része már nem találkozik ezzel a sajátossággal.

A szolgáltatás alapcíme az `OMDB_BASE_URL` környezeti változóval felülírható. Éles használatban ez üres, és az OMDb nyilvános végpontját jelenti; a végponttól végpontig tartó teszteknél viszont egy helyi mock-szerverre mutat (10.8 alfejezet).

## 10.4 A szkennelési folyamat

### Aszinkron végrehajtás

Egy több száz fájlos könyvtár feldolgozása külső API-hívásokkal együtt percekig tarthat, amit egyetlen HTTP-kérés nem várhat meg. A `ScannerService` ([scanner.service.ts](../app/backend/src/media-library/scanner.service.ts)) ezért a feltöltési miniatűr-generáláshoz hasonló „fire-and-forget” mintát követ (4. és 8. fejezet): a `POST /libraries/:id/scan` azonnal `202 Accepted` választ ad, a kliens pedig 1,5 másodpercenként lekérdezi a haladást. Ha az adott könyvtáron már fut szkennelés, a kérés `409 Conflict` választ kap.

A haladás állapota (`state`, `total`, `processed`, `matched`, `unmatched`, `error`) szándékosan **memóriában** él. Rövid életű, tranziens adat, amelynek újraindítás utáni megőrzése nem indokolna külön táblát és migrációt; a tartós információt (`lastScanAt`) a `MediaLibrary` rekord őrzi. Egy félbeszakadt szkennelés sem okoz adatvesztést, mert a következő futás pontosan ott folytatja, ahol az előző abbahagyta (lásd lent).

A folyamat teljes szekvenciáját a [mediakonyvtar-szkenneles.mmd](diagrams/mediakonyvtar-szkenneles.mmd) diagram mutatja. Lépései:

1. **Takarítás.** Azok a sorozat-címek törlődnek, amelyeknek minden epizódfájlját időközben törölték (a helyben tárolt borítójukkal együtt).
2. **Gyűjtés.** Egyetlen rekurzív CTE-lekérdezés – ugyanaz a technika, amelyet a `FoldersService.remove` használ (8. fejezet) – összegyűjti a könyvtár mappája alatti teljes részfa azon videófájljait, amelyek még nincsenek indexelve.
3. **Újrapróbálás.** Beállított metaadat-szolgáltatás esetén a korábban besorolatlan (`UNMATCHED`) címek újra lekérdezésre kerülnek.
4. **Feldolgozás.** Filmkönyvtárnál fájlonként egy cím-lekérdezés és egy `MediaTitle` rekord; sorozatkönyvtárnál a lent részletezett csoportosított feldolgozás.
5. **Lezárás.** A `lastScanAt` frissül, az állapot `DONE`-ra vált.

### Kvóta-optimalizáció

Az OMDb ingyenes kulcsa napi 1000 kérést enged. Egy 100 epizódos sorozat naiv, epizódonkénti lekérdezése 101 kérés lenne – néhány sorozat önmagában kimerítené a napi keretet. A szkennelő ezért a sorozatok fájljait előbb sorozatcím szerint csoportosítja, és:

- sorozatonként **egyetlen** cím-lekérdezést indít,
- évadonként **egyetlen** epizódlista-lekérdezést (`?i=<imdbId>&Season=<n>`), amely egy hívásban visszaadja az évad összes epizódjának címét, dátumát és értékelését,
- az epizódonkénti részletes leírást pedig **csak igény szerint** kéri le, amikor a felhasználó ténylegesen megnyitja az adott epizódot – és onnantól helyben tárolja.

Egy 5 évados, 100 epizódos sorozat így 1 + 5 = **6 kérés** 101 helyett. A 10.8 alfejezetben leírt teszt ezt számszerűen is igazolja: a mock-szerver naplója szerint a két évadra elosztott három epizód indexelése pontosan két évad-lekérdezést és nulla epizód-lekérdezést igényelt, egy epizód leírásának kétszeri megnyitása pedig egyetlen epizód-lekérdezést.

### Az „előbb kulcs nélkül, utána kulccsal” útvonal

A szkennelés első változata csak a még nem indexelt fájlokat dolgozta fel. A fejezet megírása közben, a folyamat végiggondolásakor derült ki, hogy ez az FR-26 által kifejezetten támogatott használati módot zsákutcába viszi. Ha a felhasználó API-kulcs nélkül indexeli a könyvtárát – ami egy frissen telepített rendszernél a természetes első lépés –, minden cím `UNMATCHED` lesz. A kulcs utólagos beállítása után ezek a fájlok már indexeltnek számítanak, így az újraszkennelés sosem kérdezné le őket; mindet egyenként, kézzel kellene javítani.

A javítás (`retryUnmatched`) minden szkenneléskor újrapróbálja a besorolatlan címeket. Filmnél a fájlnévből kinyert, eltárolt `parsedTitle` és évszám alapján, sorozatnál pedig találat esetén a már meglévő epizódok nevét is betölti az évadlistákból (`enrichSeriesEpisodes`). A kézzel javított (`MANUAL`) és a már párosított (`MATCHED`) címeket szándékosan nem érinti. Az újrapróbálás a sorozatok feldolgozása *előtt* fut, így ha egy sorozat most kap IMDb-azonosítót, az ugyanabban a szkennelésben felvett új epizódjai már ehhez kapcsolódva kapnak nevet.

Ugyanez a tulajdonság teszi a kvóta kimerülését is kezelhetővé: a `FAILED` állapotú szkennelés után a következő futás a még nem indexelt fájlokkal és a még besorolatlan címekkel folytatja, a már elvégzett munkát nem ismétli meg.

## 10.5 Adatmodell és HTTP-felület

### Adatmodell

A funkció három új Prisma-modellt vezet be (migráció: `20260910185447_add_media_library`), a meglévő `File` tábla szerkezetének módosítása nélkül – a `File` modell csak visszahivatkozásokat kapott.

| Modell | Szerep | Fontosabb megszorítások |
|---|---|---|
| `MediaLibrary` | Egy mappa kijelölése `MOVIE` vagy `SERIES` könyvtárként | `@@unique([ownerId, folderId])` – ugyanaz a mappa egyszer jelölhető ki |
| `MediaTitle` | A „mű” szintje: egy film vagy egy teljes sorozat | `fileId String? @unique`; `matchStatus`: `MATCHED` / `UNMATCHED` / `MANUAL` |
| `MediaEpisode` | Egy sorozat egy epizódja, pontosan egy fájlhoz kötve | `fileId @unique`; `@@unique([titleId, season, episode])` |

Néhány modellezési döntés indoklása:

- **`MediaTitle.fileId` opcionális és egyedi.** Filmnél a mű és a fájl egy-egy kapcsolatban áll, sorozatnál viszont a fájlokat az epizódok hordozzák. Külön film- és sorozat-tábla helyett egyetlen `MediaTitle` modell szolgálja ki mindkét esetet, így a könyvtár listázása, az adatlap és a kézi újrapárosítás egyetlen kódúton működik.
- **A `parsedTitle` eltárolásra kerül**, noha a megjelenített cím (`title`) a párosítás után az OMDb-ből származik. Erre három helyen van szükség: az ismételt szkennelés ez alapján ismeri fel a már létező sorozatot (kis- és nagybetűtől függetlenül), a besorolatlan címek újrapróbálása ezzel keres, a kézi újrapárosítás pedig ezzel tölti elő a keresőmezőt.
- **Az évszám szöveg, nem szám**, mert sorozatnál az OMDb tartományt ad (pl. „2008–2013”).
- **Az epizódok egyedi megszorítása** (`titleId`, `season`, `episode`) kizárja, hogy ugyanaz az epizód kétszer szerepeljen. Ha egy mappában egy epizódnak két, eltérő minőségű példánya van, a szkennelő a másodikat kihagyja.
- **Kaszkádolt törlés** mindenhol: a fájl törlésével a hozzá tartozó film- vagy epizód-rekord, a mappa törlésével a ráépülő könyvtár és annak összes címe automatikusan törlődik.

### Tárolási higiénia

A kaszkádolt törlés az adatbázis-sorokat eltávolítja, a lemezen tárolt borítókat viszont nem – ugyanaz a probléma, amelyet a 8. fejezet a miniatűrök és a hangsáv-variánsok esetében már megoldott. A médiakönyvtár ezt a mintát következetesen követi. Árván maradó borító egyik esetben sem keletkezik:

| Esemény | Kezelés |
|---|---|
| Filmként indexelt fájl törlése | `FilesService.remove` a törlés előtt eltávolítja a borítót |
| Mappa törlése | `FoldersService.remove` rekurzív CTE-vel gyűjti a részfa filmjeinek és a részfára épülő könyvtárak címeinek borítóit |
| Könyvtár törlése | `MediaLibraryService.remove` a címek borítóit is törli (futó szkennelés közben `409`) |
| Kézi újrapárosítás | A korábbi borító törlődik, mert az egy másik műhöz tartozott |
| Sorozat összes epizódjának törlése | A lista azonnal elrejti az üres sorozatot; a következő szkennelés a rekordot és a borítót is törli |

### HTTP-felület

| Metódus és útvonal | Funkció |
|---|---|
| `GET /metadata/status` | Elérhető-e a metaadat-szolgáltatás (FR-26) |
| `GET /metadata/search?q=&kind=` | OMDb-keresés a kézi újrapárosításhoz |
| `POST /libraries`, `GET /libraries` | Könyvtár létrehozása, saját könyvtárak listája |
| `PATCH /libraries/:id`, `DELETE /libraries/:id` | Átnevezés, törlés (csak az index) |
| `POST /libraries/:id/scan`, `GET /libraries/:id/scan` | Szkennelés indítása (`202`), haladás lekérdezése |
| `GET /libraries/:id/titles` | A könyvtár címeinek lapozott listája (NFR-6) |
| `GET /media-titles/:id` | Adatlap, sorozatnál az epizódlistával |
| `GET /media-titles/:id/poster` | A helyben tárolt borító |
| `PATCH /media-titles/:id/match` | Kézi újrapárosítás IMDb-azonosítóval |
| `GET /media-episodes/:id` | Epizód, a leírás igény szerinti betöltésével |

**Jogosultság-ellenőrzés.** A 7. fejezetben bevezetett `ResourceAccessGuard` megosztható erőforrásokra (mappa, fájl) készült. A könyvtár ezzel szemben nem megosztható erőforrás, hanem a tulajdonos saját nézete a saját mappája fölött, ezért a kontroller ezt a guardot tudatosan nem használja. A tulajdonosi ellenőrzést a szolgáltatásréteg végzi, egységesen minden végponton (`assertOwnedLibrary`, illetve a címeknél és epizódoknál a könyvtár tulajdonosának ellenőrzése). Könyvtárként csak saját mappa jelölhető ki: a könyvtár a mappa teljes részfáját indexeli, ezért ez – a mappa-áthelyezéshez hasonlóan (8. fejezet) – a tulajdonosra korlátozott művelet. A lejátszás és a miniatűrök továbbra is a meglévő `MediaController` végpontjain keresztül történnek, azok saját guardjaival.

## 10.6 Kézi újrapárosítás

A felhasználó az adatlapon a „Nem ez a film?” / „Nem ez a sorozat?” gombbal nyitja meg a keresőt, amelyet a rendszer a `parsedTitle` értékkel tölt elő. A találati listából kiválasztott mű IMDb-azonosítóját a `PATCH /media-titles/:id/match` végpont kapja meg, a DTO pedig már a kérés érvényesítésekor ellenőrzi az azonosító formátumát (`tt` + 6–10 számjegy). A szolgáltatás ezután újratölti a metaadatokat, és a státuszt `MANUAL`-ra állítja – ezt az ismételt szkennelés sosem írja felül.

Sorozat újrapárosításakor a cím adatainál többnek kell változnia: a meglévő epizódok nevét és értékelését az új azonosító szerinti évadlistákból újra kell tölteni. A korábban igény szerint betöltött epizód-leírásokat pedig törölni kell, mert azok egy másik sorozathoz tartozhattak; megnyitáskor a helyes leírás töltődik be. Ezt ugyanaz az `enrichSeriesEpisodes` metódus végzi, amely a besorolatlan címek újrapróbálásánál is fut (10.4 alfejezet) – a két útvonal így nem térhet el egymástól.

A funkció csak beállított metaadat-szolgáltatás mellett érhető el: kulcs nélkül a felület el sem rejti a gombot, a végpontok pedig `503 Service Unavailable` választ adnak, egyértelmű hibaüzenettel.

## 10.7 Frontend

### Oldalak és navigáció

A `/movies` és az új `/series` oldal ugyanazt a `MediaLibraryBrowser` komponenst ([MediaLibraryBrowser.tsx](../app/frontend/src/components/MediaLibraryBrowser.tsx)) használja, `kind="MOVIE"`, illetve `kind="SERIES"` paraméterrel. A fejlécbe új „Sorozatok” menüpont került, és a 9.15 alfejezetben bevezetett, mindig sötét mozi-megjelenés mindkét oldalra kiterjed. A komponens a 9.15 alfejezetben leírt Filmek oldalt váltja fel. A `MediaLibraryGrid` ennek megfelelően egyszerűsödött: a korábbi `poster` változata kivezetésre került, és a komponens ezentúl kizárólag a Galériát szolgálja ki.

### Első használat: könyvtár kijelölése

Amíg a felhasználónak nincs az adott típusú könyvtára, az oldal a poszterrács helyett a `LibrarySetupPanel`-t mutatja. Ez a meglévő `/folders/root` és `/folders/:id/contents` végpontokra épülő `FolderPicker` segítségével választatja ki a mappát – új API bevezetése nélkül. A mappaválasztó modellje szándékosan egyszerű: **a kiválasztott mappa mindig az, amelyikben éppen állunk.** Így nincs külön „belépés” és „kijelölés” művelet, amelyek különbségét a felhasználónak ki kellene találnia. Ha a metaadat-szolgáltatás nincs beállítva, a panel ezt jelzi, és azt is elmagyarázza, hogy a könyvtár ettől még használható.

A könyvtár létrehozása után a fejlécsávban a szkennelés gombja és a haladás („Szkennelés… 12/40”, majd „Kész: 38 találat, 2 besorolatlan”) látható. Több könyvtár esetén legördülő választó jelenik meg, a „Könyvtárak” gomb pedig visszanyitja a kezelőpanelt.

### Borítók és háttérkép

Mivel az OMDb nem ad fekvő háttérképet (10.3 alfejezet), a kiemelt sáv és az adatlap fejlécének hátterét a **saját videóból generált képkocka** adja. A backend minden címhez megadja, melyik fájl miniatűrje használható erre (`backdropFileId` – filmnél maga a filmfájl, sorozatnál az első olyan epizód, amelyhez készült miniatűr). Ez a kényszerből született megoldás tartalmilag is előnyös: a sáv a felhasználó tényleges tartalmát mutatja, nem egy külső promóciós képet.

A rácsban a csempék képe tartaléklánc szerint áll elő: a helyben tárolt borító, ennek hiányában a saját képkocka, végül egy ikon. A rács így metaadat-szolgáltatás nélkül is használható és rendezett marad – az FR-26 a felületen is teljesül.

### Adatlap és lejátszás

A csempére kattintva a `TitleDetailModal` nyílik meg: borító, cím, év, játékidő, IMDb-értékelés, műfajok, cselekmény, rendező és szereplők, a besorolatlan címeknél pedig egy „nincs metaadat” címke. A lejátszás a közös médianézegetőt (a 11. fejezetben bevezetett `MediaViewer`, korábban `FileViewerModal`) és azon keresztül a 9. fejezetben elkészült `VideoPlayer`-t használja. A médiakönyvtár tehát nem vezet be külön lejátszót, csak kiválasztja, melyik fájl induljon el – így a hangsáv-váltás és a feliratok (9.14 alfejezet) automatikusan itt is működnek.

Sorozatoknál az adatlap alatt évadonként csoportosított epizódlista jelenik meg. Minden epizód saját lejátszás gombbal rendelkezik, a sorra kattintva pedig lenyílik a leírás – ekkor történik meg a 10.4 alfejezetben leírt igény szerinti betöltés.

## 10.8 Tesztelés

### Unit tesztek

A funkció két, külső szolgáltatástól független részét automatizált unit tesztek fedik le (NFR-8). A backend teljes tesztkészlete 3 tesztcsomagban 26 tesztből áll, és hibátlanul lefut.

**Fájlnév-elemző** ([filename-parser.spec.ts](../app/backend/src/media-library/filename-parser.spec.ts), 16 teszt). A teszteset-készlet a gyakorlatban előforduló elnevezési konvenciókat követi, külön kitérve azokra a határesetekre, amelyek a naiv megvalósításokat elrontják: az évszámot tartalmazó cím (Blade Runner 2049), a csak évszámból álló cím (2012), a sorozatszámot tartalmazó cím (Rocky 5, regressziós teszt), a hangcsatorna-jelölés, a kiadói zárójel, valamint a felbontás-jelölés, amely sem évszámnak, sem epizódnak nem minősülhet.

**OMDb-kliens** ([omdb.client.spec.ts](../app/backend/src/media-library/omdb.client.spec.ts), 9 teszt). A tesztek a hálózatot nem érik el: a globális `fetch` helyettesítésével azt ellenőrzik, hogy a kliens helyesen állítja-e össze a kéréseket, helyesen képezi-e le az `"N/A"` mezőket, kulcs nélkül valóban nem indít-e kérést, és helyesen különbözteti-e meg a „nincs találat” (`null`) esetet a kvóta kimerülésétől és az érvénytelen kulcstól (kivétel).

### Végponttól végpontig tartó teszt mock-szerverrel

A szkennelés, a párosítás és a takarítás helyes együttműködése csak a teljes rendszeren – valódi adatbázissal, tárolóval és konténerekkel – ellenőrizhető. A valós OMDb használata erre alkalmatlan: a teszt minden futtatása a napi kvótát fogyasztaná, az eredmény a szolgáltatás aktuális adataitól függene, és a kvóta-optimalizáció nem lenne számszerűen mérhető. Ezért a teszthez egy **helyi OMDb mock-szerver** készült. Ez a valós válaszformátumot utánozza (`Response`/`Error` mezők, `"N/A"` értékek, évadlisták, borítóképek), és minden kérést típus szerint számlál.

A backend konténer a mockot a `host.docker.internal` címen éri el, a beállítást pedig egy csak a teszthez használt Compose override-fájl adja (`OMDB_API_KEY`, `OMDB_BASE_URL`), a fő `docker-compose.yml` módosítása nélkül. A teszt a valós használati sorrendet követi: előbb kulcs nélkül (egy második override-fájl a backendet akkor is kulcs nélkül indítja, ha az `app/.env`-ben valódi kulcs van), majd a mock-szerverrel, végül a lomtár (12. fejezet) és a médiakönyvtár kapcsolatát ellenőrzi. A szkript, a mock-szerver és a két override-fájl az [app/tests/api/](../app/tests/api/) mappában található.

| Csoport | Ellenőrzött viselkedés | Eredmény |
|---|---|---|
| Kulcs nélkül (FR-26) | A metaadat-szolgáltatás nem elérhető; 3 film és 4 epizód indexelése, mind `UNMATCHED`; a Breaking Bad 3 epizóddal egy sorozatként | ✅ 5/5 |
| Kulcs utólagos beállítása | Újraszkennelés: 0 új fájl és 3 újrapróbált cím, ebből 2 párosítva; borító letöltve és kiszolgálva (`200 image/jpeg`); adatlap mezői helyesek; sorozat párosítva, epizódnevek az évadlistából | ✅ 9/9 |
| Kvóta-optimalizáció | Cím-, évad-, epizód- és borító-hívások száma pontosan 5/2/0/3; az epizód-leírás első megnyitása 1 hívás, a második 0 | ✅ 3/3 |
| Kézi újrapárosítás | Keresés; a „Rocky 5” párosítása „Rocky V”-re `MANUAL` státusszal; az újraszkennelés a párosított címeket nem kérdezi le újra; sorozat újrapárosításakor a nevek újratöltődnek, a régi leírás törlődik, árva borító nem keletkezik | ✅ 6/6 |
| Lomtár és tárolási higiénia | Lomtárba helyezett film, illetve egyetlen epizódú sorozat eltűnik a könyvtárból, visszaállításkor visszatér, a borító a lomtárban megmarad; végleges törlés után a következő szkennelés a szellem-sorozat rekordját törli; fájl, mappa és könyvtár végleges törlésekor a borítók is törlődnek, könyvtártörléskor a fájlok megmaradnak | ✅ 10/10 |
| **Összesen** | | **✅ 33/33** |

Ezt megelőzően közvetlen API-tesztek igazolták a hibautakat: érvénytelen IMDb-azonosító formátuma esetén `400`, más felhasználó könyvtárához való hozzáféréskor `403`, kulcs nélküli keresésnél `503`, borító nélküli címnél `404`.

### Ellenőrzés a valódi OMDb-szolgáltatással

Az API-kulcs megszerzése után a szkennelés, a kézi keresés és az újrapárosítás a valódi szolgáltatással is ellenőrzésre került, a mock-szerveres teszthez hasonló fájlnevekkel (a teszt körülbelül 12 kérést használt a napi 1000-es keretből):

| Fájlnév | Felismert cím | Eredmény |
|---|---|---|
| `Inception.2010.1080p.BluRay.x264.mp4` | Inception (2010) | ✅ párosítva; borító (44 KB, `image/jpeg`), rendező: Christopher Nolan, 148 perc, IMDb 8,8 |
| `The.Matrix.1999.1080p.mp4` | The Matrix (1999) | ✅ párosítva, borítóval |
| `Blade Runner 2049 2017 2160p.mp4` | Blade Runner 2049 (2017) | ✅ párosítva, borítóval |
| `Rocky 5 1080p.mp4` | Rocky 5 | ⚠️ nincs találat – az OMDb a filmet „Rocky V” címen tárolja; kézi kereséssel és újrapárosítással javítva (`MANUAL`, borítóval) |
| `Breaking.Bad.S01E01…`, `…S01E02…` | Breaking Bad (2008–2013) | ✅ az évadlistából: „Pilot” (2008-01-20), „Cat's in the Bag...” (2008-01-27); az S01E01 leírása igény szerint betöltve |
| `The Office - 3x07 - Branch Closing.mp4` | The Office (2005–2013) | ✅ S03E07 „Branch Closing” (2006-11-09) |

A „Rocky 5” eset valós példája annak, amit a 10.2 alfejezet a heurisztika korlátjaként előre jelzett: a fájlnév-elemzés hibátlanul működött, a cím és az adatbázisbeli cím mégis eltér. Pontosan erre az esetre készült a kézi újrapárosítás (10.6 alfejezet).

A Filmek oldal böngészős tesztje (mappa kijelölése, szkennelés, adatlap, lejátszás) a 11. fejezet tesztcsomagjával együtt készült el, lásd 11.9 alfejezet; a megosztott mappa könyvtárkénti kijelölését (10.10 alfejezet) saját böngészős tesztje igazolja, két felhasználóval.

A 10.10 alfejezet backend-oldali jogosultság-ellenőrzését egy `curl`-alapú API-teszt igazolja: megosztás előtt a jelölés elutasításra kerül (403), VIEW szintű megosztás után sikerül, a létrejövő könyvtár kizárólag a kijelölő felhasználó saját listájában jelenik meg, ő tudja szkennelni, és egy harmadik, meg nem osztott féltől ugyanez továbbra is elutasításra kerül – **✅ 7/7**.

## 10.9 Fejlesztés közben feltárt problémák

**Windows által lefoglalt porttartomány.** A migráció létrehozásakor a Prisma nem érte el a Postgres konténert a hoszt gépről, noha a portleképezés konfigurálva volt. A konténer újraindítása után a valódi ok is kiderült: `bind: access permission violation`. A Hyper-V/WinNAT egész porttartományokat foglal le (`netsh interface ipv4 show excludedportrange protocol=tcp`), és az addig használt 55432-es port az 55428–55527 tartományba esett. A hoszt oldali port 15432-re változott, az okot és a diagnosztikai parancsot pedig a `.env.example` is rögzíti. A jelenség a konténerizációs környezet sajátossága, ezért a 15. fejezet is kitér rá.

**A Prisma kliens nem generálódott újra.** A `prisma migrate dev` a Prisma 7-es verziójában a migrációt létrehozta és alkalmazta, a TypeScript-kliens azonban nem frissült. A fordító ezért az új modelleket nem ismerte (`Property 'mediaLibrary' does not exist`). A megoldás a `prisma generate` explicit futtatása a migráció után.

**A dokumentálás mint ellenőrzés.** A 10.4 alfejezetben leírt „előbb kulcs nélkül” zsákutca, az árván maradó borítók és az üresen maradó sorozat-csempék nem a tesztelés, hanem a fejezet megírása közben, a folyamat végiggondolásakor derültek ki. Mindhárom hiba javításra került, és a végponttól végpontig tartó teszt mindhármat lefedi. Ez a projekt munkamódszerének – tervezés, megvalósítás, majd dokumentálás – kézzelfogható haszna: a döntések írásos indoklása olyan hibákat hozott felszínre, amelyeket a kód önmagában elrejtett.

## 10.10 Kiegészítés – megosztott mappa mint könyvtár

A 12. fejezet elkészülte (mappamegosztás, öröklődő jogosultság) után derült ki, hogy a médiakönyvtár ezt nem tudja kihasználni: a `create()` a mappa **tulajdonjogát** követelte meg, még akkor is, ha valaki más csak *megtekintésre* akarta kijelölni könyvtárnak egy vele megosztott mappát – pontosan azt a hiányosságot, amelyet a fejezet korábbi kiadása a Korlátozások közt már előre jelzett („a megosztás megvalósítása után ez bővíthető”).

A javítás egyetlen ellenőrzést cserél ki ([media-library.service.ts](../app/backend/src/media-library/media-library.service.ts)): a szigorú `folder.ownerId === user.userId` helyett a `PermissionsService.hasFolderAccess(userId, folderId, 'VIEW')` dönt – ugyanaz a, a 12.1 alfejezetben bevezetett, közvetlen és örökölt jogosultságot egyaránt figyelembe vevő ellenőrzés, amit a `ResourceAccessGuard` is használ. A választás tudatos: a könyvtár csak **indexel**, nem módosítja a mappát (10.1 alfejezet), ezért – a mappa-áthelyezéssel ellentétben, ami a teljes részfát átstrukturálja – nem indokolt a tulajdonosra korlátozni; elég, ha a felhasználó legalább megtekintheti a tartalmat.

A létrejövő `MediaLibrary` ekkor is a *kijelölő* felhasználóé marad – a séma már eddig is `@@unique([ownerId, folderId])` szerint, felhasználónként külön rekordot tárol, így ha mind a mappa tulajdonosa, mind a megosztott fél könyvtárként jelöli ki ugyanazt a mappát, mindketten a saját, önálló indexüket kapják (saját szkenneléssel, saját párosítási állapottal). **Dokumentált egyszerűsítés:** ez azt jelenti, hogy ugyanannak a mappának a többszöri, különböző felhasználók általi indexelése a kvótás OMDb-lekérdezéseket (10.3 alfejezet) is megsokszorozza – egy megosztott, közösen újrafelhasználható index továbbfejlesztési lehetőség maradna.

### A mappaválasztó is megosztott tartalmat kért

A backend javítása önmagában nem lett volna elég: a könyvtár-kijelöléshez használt `FolderPicker` ([FolderPicker.tsx](../app/frontend/src/components/FolderPicker.tsx)) – amelyet a 12.3 alfejezetben az áthelyezés/másolás célmappa-választása is újrafelhasznál – kizárólag a `GET /folders/root` végpontról indult, ami *csak* a felhasználó saját gyökérmappáit adja vissza. Emiatt egy megosztott mappa a gyökérszintről sosem volt elérhető, függetlenül attól, hogy a backend már engedte volna a kijelölést.

A javítás a mappaválasztó gyökérszintjéhez egy „Saját mappák”/„Megosztva velem” fület ad: utóbbi a már meglévő `GET /shared-with-me` végpontot ([permissions.service.ts](../app/backend/src/permissions/permissions.service.ts), 12.2 alfejezet) hívja, és a benne szereplő mappák közül lehet választani. Egy megosztott mappa **belsejébe** lépve a navigáció ugyanazt a `GET /folders/:id/contents` végpontot használja, mint eddig – ez a jogosultság-öröklés miatt már önmagában helyesen működik, mind saját, mind megosztott mappafán belül. Mivel a `FolderPicker` közös komponens, ez a javítás az áthelyezés/másolás célmappa-választását is javítja: eddig egy fájlt sem lehetett a felületről egy megosztott mappába mozgatni/másolni, csak a hozzá tartozó URL ismeretében.

![Megosztott mappa kijelölése filmkönyvtárnak](kepek/10-megosztott-filmkonyvtar.png)

## 10.11 Korlátozások

- **Angol nyelvű metaadatok.** Az OMDb-nek nincs nyelvi paramétere, a cselekmény és a cím angolul jelenik meg.
- **Nincs hivatalos háttérkép.** A kiemelt sáv a saját képkockát használja; ha egy fájlhoz nem készült miniatűr (pl. ismeretlen kodek), a háttér színátmenet.
- **Napi 1000 kérés.** Nagy könyvtár első indexelése több napra is elnyúlhat. A folyamat ilyenkor megszakad, és a következő napon folytatható.
- **A besorolatlan címek újrapróbálása kvótát fogyaszt.** Egy ténylegesen nem létező cím minden szkenneléskor egy kérést igényel; ennek elkerülése (pl. próbálkozásszám-korlát) továbbfejlesztési lehetőség.
- **Heurisztikus felismerés.** A szokatlan elnevezésű fájlok hibásan vagy egyáltalán nem ismerhetők fel; az utóbbiak – például egy sorozatkönyvtárban lévő, epizód-jelölés nélküli extra tartalom – nem jelennek meg a könyvtárban.
- **A haladás memóriában él.** A backend újraindítása a futó szkennelés állapotát elveszíti; a már elvégzett munka megmarad, a szkennelés újraindítható.
- **A megosztott mappa indexelése nem osztott.** A 10.10 alfejezetben leírtak szerint minden felhasználó saját, önálló indexet épít ugyanarra a megosztott mappára – nincs egyetlen, közösen újrafelhasznált könyvtár-rekord.

## 10.12 Következő lépés

A 11. fejezet a felhasználói felület újratervezését mutatja be: a helyi menüt, a fájlinformációs panelt és az új médianézegetőt. A 15. fejezet a teljes rendszer konténerizációját (Docker Compose, nginx reverse proxy) írja le összefüggően, beleértve az ebben a fejezetben feltárt porttartomány-problémát és a Compose override-fájlok tesztcélú használatát. A 16. fejezet a tesztelési stratégiát foglalja össze, amelyhez az itt elkészült unit tesztek és a mock-szerveres végponttól végpontig tartó teszt mintát adnak.
