# 16. Tesztelés

## 16.1 Áttekintés és a tesztelési stratégia elve

A dolgozat kulcsfontosságú üzleti logikáját (hitelesítés, jogosultság-ellenőrzés, fájlkezelés) automatizált tesztek fedik le (NFR-8). A 6–14. fejezet mindegyike a saját, adott fejezetben elkészült funkciójához illesztve, a fejezet végén dokumentálta a tesztelést – ez a fejezet nem ismétli meg ezeket a részleteket, hanem **összefoglalja a mögöttes stratégiát**: miért pont ez a három szint alakult ki, melyik szint mit fed le, és mekkora az így elért összesített lefedettség.

A projekt során három, egymásra épülő tesztelési szint alakult ki, amely a szakirodalomban tesztpiramisként ismert felosztásnak (Cohn, 2009) felel meg:

| Szint | Eszköz | Mit fed le | Mit NEM fed le (tudatosan) |
|---|---|---|---|
| **Unit teszt** | Jest (backend) | Tiszta, külső rendszertől (adatbázis, fájlrendszer, hálózat) független logika | Adatbázis-lekérdezések, `ffmpeg`/`sharp` tényleges futtatása, HTTP-réteg |
| **API/integrációs teszt** | `curl`-alapú bash szkriptek, a futó Docker-összeállítás ellen | Végponttól végpontig tartó szerveroldali viselkedés: jogosultság, adatbázis-állapot, fájlrendszer, külső folyamatok (`ffmpeg`) | Felhasználói felület, böngésző-specifikus viselkedés |
| **Böngészős (E2E) teszt** | Playwright, az éles (production) Docker-összeállítás ellen | A teljes felhasználói folyamat, valódi Chrome böngészőben, a felülettel ténylegesen ahogy egy felhasználó látja | Ritkán bekövetkező hibaágak, amelyek a felületről nehezen előidézhetők |

Ez a felosztás nem előre eldöntött terv volt, hanem a 8. fejezetben (a médiakezelés első, `ffmpeg`-et és valódi fájlrendszert igénylő moduljainál) alakult ki, és onnantól minden további fejezet ugyanezt a mintát követte: **azt kell unit teszttel lefedni, ami gyors és determinisztikus tud maradni; azt, ami valódi adatbázist/fájlrendszert/külső folyamatot igényel, a futó rendszer ellen kell tesztelni.** Egy `ffmpeg`-hívást vagy egy rekurzív CTE-lekérdezést mockolni annyit érne, mint a mockot tesztelni, nem a tényleges viselkedést.

## 16.2 Unit tesztek

A backend teljes unit tesztkészlete – a projekt egészében – **7 tesztcsomagban 67 tesztből** áll, és hibátlanul fut (`npm run test`, [package.json](../app/backend/package.json)):

| Tesztcsomag | Teszt | Fejezet | Mit fed le |
|---|---|---|---|
| [app.controller.spec.ts](../app/backend/src/app.controller.spec.ts) | 1 | 6. | A NestJS-alapkiépítés egészség-ellenőrzése |
| [filename-parser.spec.ts](../app/backend/src/media-library/filename-parser.spec.ts) | 16 | 10. | Fájlnév-alapú cím-/évad-/epizód-felismerés, határesetek |
| [omdb.client.spec.ts](../app/backend/src/media-library/omdb.client.spec.ts) | 9 | 10. | OMDb-kliens kérésösszeállítás, hibaágak, `fetch` mockolva |
| [file-type.spec.ts](../app/backend/src/files/file-type.spec.ts) | 13 | 11. | MIME-/kiterjesztés-alapú típusfelismerés |
| [media-metadata.spec.ts](../app/backend/src/media/media-metadata.spec.ts) | 16 | 11. | EXIF-/videótechnikai adatok kiolvasása és leképezése |
| [copy-name.spec.ts](../app/backend/src/common/copy-name.spec.ts) | 7 | 12. | A másolat-elnevezés számozási szabálya |
| [date-range-filter.spec.ts](../app/backend/src/files/date-range-filter.spec.ts) | 5 | 14. | Galéria felvételi dátumtartomány-szűrő, `takenAt`/`createdAt` visszaesés |
| **Összesen** | **67** | | |

Közös jellemzőjük, hogy mindegyik **tiszta függvényeket** tesztel – bemenet, kimenet, mellékhatás (adatbázis, fájlrendszer, hálózat) nélkül, vagy a mellékhatást explicit mockolva (`omdb.client.spec.ts` a `fetch`-et). A `test:cov` szkript ([package.json](../app/backend/package.json)) lefedettségi jelentést is tud generálni, a dolgozat azonban tudatosan nem százalékos lefedettséget, hanem konkrét, névvel megnevezett eseteket (pl. „a `constructor` nevű fájl kiterjesztése”, „30000/1001 tört képfrekvencia kerekítése”) használ a minőség jelzésére – egy magas lefedettségi szám önmagában nem garantálja, hogy a valóban kockázatos határeseteket is lefedi.

## 16.3 API/integrációs tesztek

A backend fő üzleti logikájának – jogosultság-öröklés, lomtár-kaszkád, keresés hatóköre, kvóta-optimalizált külső API-hívás, jelátalakítás – helyessége csak a **teljes rendszeren**, valódi adatbázissal, tárolóval és (ahol releváns) `ffmpeg`-gel ellenőrizhető. Ehhez minden érintett fejezet egy önálló, egyszer használt felhasználókkal dolgozó `curl`-alapú bash szkriptet készített, amely a futó Docker-összeállítás ellen fut. A szkriptek az [app/tests/api/](../app/tests/api/) mappában vannak, a `futtat_mind.sh` egyetlen paranccsal lefuttatja őket (az előfeltételeket a mappa README-je írja le). A fejlesztés során ezek ideiglenes munkafájlként készültek; a dolgozat ellenőrzésekor kerültek a repóba, a végleges rendszerhez igazítva (a lomtár óta a törlés lomtárba helyez, a szkennelés indítása `202 Accepted`), és a végleges rendszeren mind hibátlanul lefutottak:

| Fejezet | Szkript | Fedett terület | Eredmény |
|---|---|---|---|
| 10. | [10_mediakonyvtar_teszt.sh](../app/tests/api/10_mediakonyvtar_teszt.sh) (helyi OMDb mock-szerverrel) | Szkennelés, párosítás, kvóta-optimalizáció, takarítás, kulcs nélküli/kulcsos működés, lomtár és médiakönyvtár | ✅ 33/33 |
| 10.10 | [10_megosztott_konyvtar_teszt.sh](../app/tests/api/10_megosztott_konyvtar_teszt.sh) | Megosztott mappa könyvtárkénti kijelölése, jogosultság, személyes index | ✅ 7/7 |
| 11. | [11_fajlinformaciok_teszt.sh](../app/tests/api/11_fajlinformaciok_teszt.sh) | Fájl-/mappainformációk, jogosultság, hibaágak | ✅ 16/16 |
| 12. | [12_drive_funkciok_teszt.sh](../app/tests/api/12_drive_funkciok_teszt.sh) | Megosztás és öröklődés, lomtár, másolás, rendezés, keresés, mappaszín | ✅ 37/37 |
| 13. | [13_univerzalis_lejatszas_teszt.sh](../app/tests/api/13_univerzalis_lejatszas_teszt.sh) | Átcsomagolás, újrakódolás, hibaág, range-request az átalakított kimeneten | ✅ 7/7 |
| 14. | [14_kontextualis_kereses_teszt.sh](../app/tests/api/14_kontextualis_kereses_teszt.sh) | Galéria névtöredék-/dátumtartomány-szűrő, keresés `folderId` mezője, Filmek cím-/műfaj-szűrő és műfaj-lehetőséglista | ✅ 10/10 |
| **Összesen** | | | **✅ 110/110** |

A 10. fejezet emellett a valódi OMDb-szolgáltatással is végzett kiegészítő ellenőrzést (10.8 alfejezet) – ez a napi kvótát fogyasztja, ezért nem ismételhető minden futtatáskor, és a fenti összesítésbe sem került bele. A 13. fejezet nagy fájlos feltöltési javítását egy valódi, 2200 MiB-os fájl feltöltésével igazoltuk (a régi, 2048 MiB-os korlátnál nagyobb méret, `201 Created` válasszal, helyes `sizeBytes` mezővel) – ez egy egyszeri, célzott ellenőrzés volt, nem egy ismételhető szkript része.

## 16.4 Böngészős (E2E) tesztek

A böngészős tesztkészlet – Playwright, valódi Chrome-mal – **6 tesztfájlban 29 tesztből** áll, mindig az **éles (production) Docker-összeállítás** ellen fut (nem a fejlesztői szerver ellen), és a felületet kizárólag szerepkörök és akadálymentes nevek alapján éri el (pl. `getByRole("menuitem", { name: "Törlés" })`), sosem CSS-osztályok alapján:

| Tesztfájl | Teszt | Fejezet |
|---|---|---|
| [mediakonyvtar.spec.ts](../app/frontend/e2e/mediakonyvtar.spec.ts) | 2 | 10. |
| [fajlkezeles.spec.ts](../app/frontend/e2e/fajlkezeles.spec.ts) | 12 | 11. |
| [mobil.spec.ts](../app/frontend/e2e/mobil.spec.ts) | 1 | 11. |
| [drive-funkciok.spec.ts](../app/frontend/e2e/drive-funkciok.spec.ts) | 9 | 12. |
| [univerzalis-lejatszas.spec.ts](../app/frontend/e2e/univerzalis-lejatszas.spec.ts) | 2 | 13. |
| [kontextualis-kereses.spec.ts](../app/frontend/e2e/kontextualis-kereses.spec.ts) | 3 | 14. |
| **Összesen** | **29** | |

Mind a 29 teszt egyetlen közös, egymás után lefuttatott menetben is hibátlanul lefut – ez szigorúbb próba, mint az egyes tesztfájlok önálló futtatása, mert az összes fejezet tesztje ugyanazon a kódon, ugyanazon a Docker-összeállításon, egymást követően, közös adatbázison fut végig. A böngészős tesztek API-kulcs nélküli backend ellen futnak (FR-26; a [compose.omdb-kulcs-nelkul.yml](../app/tests/api/compose.omdb-kulcs-nelkul.yml) override-fájllal), így nem függnek a külső OMDb-szolgáltatás elérhetőségétől: valódi kulccsal a Filmek-tesztek a külső szolgáltatás pillanatnyi lassúsága miatt időtúllépéssel elbukhatnak, ahogy a dolgozat ellenőrzésekor egyszer meg is történt.

A szerepkör-alapú elérés nem csak tesztelési kényelem: egy teszt csak akkor talál meg egy elemet, ha az a segítő technológiák (képernyőolvasók) számára is helyesen van jelölve (`role`, `aria-label`) – a tesztcsomag egyben a felület akadálymentes jelölésének folyamatos ellenőrzése is (11.8 alfejezet).

### Tesztadatok: szintetikus, kicsi, reprodukálható

A böngészős tesztekhez szükséges fájlokat (fényképek, rövid videók) egyetlen szkript, a [generate.mjs](../app/frontend/e2e/fixtures/generate.mjs) állítja elő – vektoros SVG-ből renderelt, néhány KB-os „fényképek” (EXIF-adatokkal), valamint `ffmpeg`-gel generált, néhány másodperces szintetikus videók (`testsrc2`/`sine` forrásból). A kész fájlok a repóban vannak, így minden tesztfuttatás ugyanazokat a fájlokat használja, és nincs szükség külső, licencelt médiaanyagra. A 13. fejezet univerzális lejátszás tesztjéhez a szkript két, kifejezetten inkompatibilis kódolású változatot is előállít (H.264/AAC `.mov` a gyors átcsomagoláshoz, MPEG-4/MP3 `.avi` a teljes újrakódoláshoz) – utóbbiból egy nagyobb felbontású/hosszabb változatot is, hogy az átalakítás a tesztben ténylegesen mérhető ideig tartson.

### Záró ellenőrzés

A dolgozat lezárásakor mindhárom tesztszintet újrafuttattuk a végleges rendszeren. Ez a záró ellenőrzés három, addig rejtve maradt hibát tárt fel: a médiakönyvtár nem szűrte ki a lomtárba helyezett fájlokat ([media-library.service.ts](../app/backend/src/media-library/media-library.service.ts)), a Galéria havi csoportosítása a rendezés bevezetése óta szétesett, mert a Galéria nem kért rendezést ([MediaLibraryGrid.tsx](../app/frontend/src/components/MediaLibraryGrid.tsx)), a megosztás böngészős tesztjének időnkénti bukását pedig a teszt bejelentkeztető segédfüggvényében ([helpers.ts](../app/frontend/e2e/helpers.ts), `signIn`) lévő versenyhelyzet okozta (12. fejezet). A javításuk után mind a 67 unit teszt, mind a 110 API-ellenőrzés és mind a 29 böngészős teszt hibátlanul lefut.

## 16.5 Fejlesztés közben feltárt problémák – mit tanultunk magáról a teszteléséről

A projekt során ismétlődően előkerülő hibaosztályok jó rálátást adtak arra, hogy a böngészős tesztelésben *hol* érdemes különös figyelmet fordítani – ezeket az egyes fejezetek saját „Fejlesztés közben feltárt problémák” alfejezete már részletesen dokumentálta, itt csak a mintázatokat foglaljuk össze:

- **Kétértelmű szöveg-alapú lokátorok.** Egy `getByText(...)` – pontos egyezés (`exact: true`) nélkül – könnyen ütközik egy hosszabb, a keresett részletet tartalmazó szöveggel (pl. egy toast-értesítés a fájlnévvel). Ez a 12. fejezet lomtár-tesztjénél okozott „strict mode violation” hibát; a következetes javítás mindenütt a pontos egyezés előírása volt.
- **A DOM-hierarchia feltételezése lokátor-navigációnál.** A `.locator("..")` (egy szinttel feljebb lépés) csak akkor működik helyesen, ha a tényleges DOM-szerkezet valóban egy szintre teszi a keresett és a hivatkozási elemet – a 12. fejezetben egy hibás feltételezés miatt egy teszt a teljes 60 másodperces időkorlátig várakozott, mielőtt hibával leállt volna, mert a keresett gomb valójában két szinttel feljebb volt.
- **A natív böngésző-viselkedés (húzd-és-dobd) kézi szimulációval nem mindig reprodukálható.** A 12. fejezet húzd-és-dobd tesztje kimutatta, hogy Chromium alatt a nyers egérgesztusokkal (`mouse.move`/`down`/`up`) vezérelt húzás nem indítja el a böngésző natív HTML5 drag-and-drop mechanizmusát – csak a Playwright beépített `Locator.dragTo()` metódusa működött megbízhatóan.
- **Optimista alapállapot valódi hibát okozhat.** A 13. fejezet legkomolyabb, böngészős teszteléssel feltárt hibája (részletesen: 13.5 alfejezet) abból adódott, hogy a lejátszó a valódi szerverállapot ismerete előtt „ready”-nek feltételezte magát – ez nem tesztelési, hanem alkalmazáshiba volt, amit a teszt tárt fel.
- **Egy „ártalmatlannak” tartott időszakos hiba valódi versenyhelyzetet rejtett.** A 12. fejezet megosztás-tesztjének ritka bukását sokáig a gép terhelésének tulajdonítottuk; a dolgozat ellenőrzésekor derült ki, hogy a teszt bejelentkeztető segédfüggvényében versenyhelyzet volt (részletesen: 12.10 alfejezet). Tanulság: egy időnként jelentkező hibát érdemes a végére járni, nem a környezetre fogni.
- **A fejlesztői környezet (nem az alkalmazás) okozta időtúllépések.** A 15.6 alfejezetben összefoglalt környezeti jelenségek (porttartomány-foglalás, az nginx állott upstream-kapcsolata, WSL2 lemezterület-kimerülés) mindegyike úgy jelentkezett, mintha a teszt vagy az alkalmazás hibás lenne – a helyes diagnózishoz minden esetben a közvetlen `curl`/`docker`-szintű ellenőrzés (nem csak a teszt újrafuttatása) vezetett el.

## 16.6 Korlátozások

- **Nincs folyamatos integráció (CI/CD).** A teszteket (unit, API, böngészős) minden esetben manuálisan futtattuk a fejlesztés során; nincs `GitHub Actions`-höz vagy más CI-szolgáltatáshoz kötött, minden commitra automatikusan lefutó pipeline.
- **Nincs számszerű kódlefedettségi célkitűzés.** A `test:cov` eszköz elérhető, de a dolgozat tudatosan nem lefedettségi százalékot, hanem konkrét, kockázatos eseteket használ minőségi mércének (16.2 alfejezet).
- **Nincs terheléses/teljesítményteszt.** A rendszer válaszideje (pl. a 11.3 alfejezetben mért fájlinformáció-lekérdezés) egyedi méréseken alapul, nem szisztematikus terheléses teszten.
- **Nincs dedikált biztonsági (penetrációs) teszt.** A biztonsági követelmények (NFR-3, NFR-4) betartását funkcionális tesztek (pl. „más felhasználó nem érheti el”, „path traversal elleni védelem”) közvetve igazolják, célzott biztonsági tesztelés nem történt.
- **A hangsáv-váltás és a feliratok nincsenek a rendszeresen futtatott tesztkészletben.** Ezeket (8.11, 9.14 alfejezet) csak a fejlesztés idején futtatott böngészős forgatókönyv és közvetlen `curl`/`ffprobe`-ellenőrzés igazolta (9.16 alfejezet); a jelenlegi unit-, API- és böngészős tesztkészlet nem fedi le őket.
- **A böngészős tesztek nem törlik a létrehozott felhasználókat** (11.11 alfejezet) – minden futtatás új, `e2e-ui-…`/hasonló e-mail-címmel rendelkező felhasználókat hoz létre, amelyek az adatbázisban maradnak.

## 16.7 Következő lépés

A 17., záró fejezet összegzi a dolgozat eredményeit – a követelményspecifikációval (3. fejezet) szembeállítva –, és kijelöli a továbbfejlesztési lehetőségeket, amelyek közül többre (nyilvános megosztási link, adaptív bitrátájú streaming, folytatható feltöltés) a korábbi fejezetek korlátozás-alfejezetei már előre mutattak.
