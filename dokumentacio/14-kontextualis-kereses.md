# 14. Kontextuális keresés

## 14.1 Áttekintés és lefedett követelmények

A 12. fejezetben elkészült keresés (FR-36) egy önálló, a navigációban mindig látható „Keresés” menüpont mögött, egy dedikált `/search` oldalon jelenítette meg a találatokat – ugyanazon a listán belül, mappákra és fájlokra bontva, típustól függetlenül. A napi használat során ez a megoldás idegennek hatott a Fájlok, Galéria és Filmek/Sorozatok oldalak saját, tartalomtípusra szabott böngészési élményéhez képest: a felhasználó jellemzően nem egy általános, a teljes fájltárra kiterjedő keresést szeretett volna indítani egy külön oldalon, hanem az éppen nézett oldal tartalmát szűkíteni – és minél inkább egy adott tartalomtípusban keresett (fénykép, film), annál inkább egy, arra a típusra jellemző szempont szerint: mikor készült a kép, milyen címmel vagy műfajjal fut a film.

Ebből született a 3. fejezetben rögzített FR-42–FR-43 követelménycsoport, amelynek megvalósítását ez a fejezet dokumentálja. A csoport nem egy új keresőmotort vezet be – a `SearchService` (12.8 alfejezet) fájlnév-töredékes lekérdezése változatlan maradt –, hanem a keresés **felületi elhelyezését és típustudatosságát** alakítja át:

| Azon. | Követelmény | Megvalósítja |
|---|---|---|
| FR-36 | Keresés a saját és a megosztott tartalmak között (12. fejezet, itt a felület költözik) | `SearchService`, `FileSearchBox` |
| FR-42 | Galéria – névtöredék és felvételi dátumtartomány szerinti szűkítés | `File.takenAt`, `MediaService.detectTakenAtAsync`, `date-range-filter.ts`, `MediaLibraryGrid` |
| FR-43 | Filmek/Sorozatok – cím-töredék és műfaj szerinti szűkítés a könyvtár fejlécéből | `MediaLibraryService.listTitles`/`listGenres`, `MediaLibraryBrowser` |

## 14.2 Tervezés

### Hol legyen a keresés?

Három, egymástól független hely kapott saját, a tartalmához illő keresőt ahelyett, hogy egy közös találati oldal maradt volna a bejárási pont:

- **Fájlok** – a mappák/fájlok neve szerinti keresés (a régi `/search` funkciója) a fájlböngésző fejlécébe épített, ikonra kattintva kinyíló mezővé és lenyíló találati panellé alakult. Ez a legkevésbé „típusos” keresés – továbbra is a teljes névre keres, mappákra és fájlokra egyaránt –, ezért itt nem kapott új szűrőszempontot, csak új helyet.
- **Galéria** – a fényképek jellemzően nem a fájlnevükről, hanem arról azonosíthatók, *mikor* készültek. Ehhez a meglévő EXIF-kiolvasás (11.3 alfejezet, `media-metadata.ts`) adja az adatot, csak eddig kizárólag igény szerint, a fájlinformációs panel megnyitásakor olvasta ki a rendszer – egy dátumtartomány szerinti *szűrés* viszont minden listázott képnél igényelné ezt az adatot, ismételten, minden kereséskor. Ez a döntés – hogy a technikai/EXIF-adatokat szándékosan nem tároljuk, hanem lekérdezéskor olvassuk ki (11.3 alfejezet indoklása) – itt már nem tartható: a `File` modell egy új, nullázható `takenAt` oszlopot kapott.
- **Filmek/Sorozatok** – a szkennelés (10. fejezet) már úgyis letölti és eltárolja a címet, évet és műfajokat az OMDb-ből; ezekre szűrni tehát nem igényel új adatforrást, csak új lekérdezési paramétereket a már létező `listTitles` végponton.

### A felvételi dátum tárolása: aszinkron, a miniatűr-generáláshoz hasonló minta

A `takenAt` oszlop kitöltése a feltöltéshez kapcsolódik, nem a lekérdezéshez: a `FilesService.upload` – pontosan úgy, ahogy eddig is elindította a miniatűr-generálást (`generateThumbnailAsync`) és videóknál a hangsáv-detektálást (`detectAudioTracksAsync`) – kép feltöltésekor elindítja a `MediaService.detectTakenAtAsync` fire-and-forget háttérfolyamatot. Ez a `probeMediaMetadata` (már meglévő, a fájlinformációs panelhez írt) EXIF-kiolvasóját hívja meg, és siker esetén egy nyers `UPDATE`-tel írja be az eredményt – ugyanazzal a technikával (nem a Prisma `update`-jével, hogy a művelet ne módosítsa az `updatedAt` mezőt), mint a hangsáv-detektálás. Ha nincs EXIF-adat (vagy a fájl nem kép), a mező `null` marad – ez nem hiba, csak hiányzó információ.

**Tervezési döntés: mi történjen az EXIF nélküli fényképekkel a szűrőben?** Két lehetőség kínálkozott: (a) az EXIF nélküli fényképek egyszerűen sosem jelennek meg egyetlen dátumszűrésnél sem, vagy (b) a szűrés ilyenkor a feltöltés idejére (`createdAt`) esik vissza. Az (a) opció egy felhasználó számára megmagyarázhatatlanul tüntetne el fényképeket a szűrt nézetből – egy telefonnal, EXIF-adat nélkül exportált kép soha nem kerülne elő semmilyen dátumtartományra szűrve. A (b) opciót választottam: a `takenAtRangeFilter` ([date-range-filter.ts](../app/backend/src/files/date-range-filter.ts)) egy `OR`-ral kombinált Prisma-feltételt épít – vagy a `takenAt` esik a tartományba, vagy (`takenAt IS NULL` mellett) a `createdAt`. Dokumentált egyszerűsítés: ez azt jelenti, hogy egy EXIF nélküli, régen készült, de csak most feltöltött fénykép a *feltöltés* dátuma szerint kerül elő, nem a valódi (ismeretlen) felvételi dátum szerint – ez a legjobb elérhető közelítés, hiszen a valódi dátum sehol nincs megőrizve.

### Nincs visszamenőleges (backfill) EXIF-kiolvasás

A `takenAt` kizárólag **új** feltöltéseknél töltődik ki – a funkció bevezetése előtt már feltöltött fényképeknél a mező `null` marad, és örökre az is marad, amíg a fájlt valaki újra fel nem tölti. Egy visszamenőleges, az összes meglévő fájlt átvizsgáló egyszeri háttérjob (hasonlóan a médiakönyvtár szkenneléséhez, 10.4 alfejezet) technikailag megvalósítható lenne, de ezen dolgozat keretein belül szándékosan nem készült el – ugyanaz a hatókör-korlátozási elv, mint amit a 10.11 és a 12.11 alfejezet is több helyen alkalmaz: a funkció az *innentől* keletkező adatra helyesen működik, a meglévő adat migrálása külön, itt nem vállalt munka (17. fejezet, továbbfejlesztési lehetőség).

### Miért lenyíló panel, és nem egy szűkebb, de továbbra is önálló oldal?

A Fájlok keresőjénél felmerült, hogy a `/search` oldal megmaradjon, csak a bejárási pontja változzon (pl. egy ikon a Fájlok fejlécében, ami a `/search` oldalra navigál). Ez azonban nem oldotta volna meg az eredeti problémát: a felhasználó visszajelzése kifejezetten arra vonatkozott, hogy a keresés *legyen a helyén*, ne szakítsa meg a böngészést egy oldalváltással. A végleges megoldás – egy, a fejlécbe épített ikon, amire kattintva egy mező és egy alatta megjelenő, legfeljebb 20-20 mappát/fájlt mutató lenyíló panel nyílik ki, kattintásra a találat mappájába navigálva – a felhasználó a Fájlok oldalon *marad*, a találatok pedig a kontextusban jelennek meg. A korlátozott (nem lapozható) találatszám dokumentált egyszerűsítés: egy személyes fájltár névtöredékes keresésénél a gyakorlatban ritkán van 20-nál több egyidejű találat, és a funkció így nem igényel egy teljes, önálló találati oldal fenntartását.

## 14.3 Megvalósítás

### Fájlok: `FileSearchBox`

A [FileSearchBox.tsx](../app/frontend/src/components/FileSearchBox.tsx) önmagában zárt komponens, amelyet a `FolderBrowser` a fejlécébe (az „Új mappa” gomb mellé) illeszt. Alapállapotban egy ikongomb; kattintásra egy 300 ms-mal késleltetett (debounce-olt) mező jelenik meg, amely a meglévő `GET /search?q=` végpontot hívja, `pageSize=20` paraméterrel. A találati panel (`role="listbox"`) mappákra és fájlokra bontva listáz, kattintásra a fájl esetében annak *tartalmazó mappájába* navigál – ehhez a `SearchService` fájltalálatai egy új `folderId` mezőt kaptak (`SearchFileDto`), mert az eredeti `FileSummaryDto` ezt nem tartalmazta. A panel `Escape`-re és a panelen kívülre kattintásra is bezáródik.

### Galéria: dátumtartomány- és névtöredék-szűrő

A `MediaLibraryGrid` (`type="image"` esetén) a fejlécében egy névtöredék-mezőt és két dátumválasztót jelenít meg. A lekérdezés a meglévő `GET /files?type=image` végpontra épül, három új, opcionális paraméterrel (`q`, `takenFrom`, `takenTo`) – a `ListFilesQueryDto` ezekkel bővült, a `FilesService.listMine` pedig a `takenAtRangeFilter` segédfüggvényt alkalmazza a Prisma-lekérdezés `where` ágában. A hónap szerinti csoportosítás (9., 11. fejezet) tudatosan *nem* változott: továbbra is a feltöltés idejét (`createdAt`) használja, nem a felvételi dátumot – ez azt jelenti, hogy egy 2024 júliusára szűrt kép a „2026. szeptember” (a mai, feltöltési hónap) csoportfejléc alatt jelenhet meg, ha csak most töltötték fel. Ez egy tudatosan vállalt következetlenség: a csoportosítás átállítása a felvételi dátumra egy jóval nagyobb, a fejezet keretein túlmutató újratervezést igényelt volna (pl. mit tegyen a csoportosítás egy EXIF nélküli képpel), miközben a *szűrés* önmagában is hasznos marad enélkül is.

### Filmek/Sorozatok: cím- és műfaj-szűrő

A `MediaLibraryBrowser` fejléce egy cím szerinti mezőt és egy műfaj-legördülőt kapott. A `GET /libraries/:id/titles` végpont `ListTitlesQueryDto`-ja `q` (cím-töredék, kis-nagybetű érzéketlen `contains`) és `genre` (pontos egyezés a `genres` tömbben, Prisma `has` operátor) paraméterekkel bővült. A műfaj-legördülő lehetőséglistáját egy új végpont, a `GET /libraries/:id/genres` adja – a `MediaLibraryService.listGenres` a könyvtár összes címének `genres` tömbjét JavaScriptben lapítja egy `Set`-be és rendezi ábécésorrendbe (magyar lokalizációval, `localeCompare(..., 'hu')`); dokumentált egyszerűsítés, hogy ez nem SQL `unnest`-tel történik – egy személyes médiakönyvtár méretében ez a különbség elhanyagolható. A szűrő csak akkor tölti ki (nem szinkronizált) állapotát, ha a felhasználó könyvtárat vált – más könyvtárban más műfajok léteznek, egy átöröklött szűrő némán üres listát mutatna.

## 14.4 Tesztelés

### Unit teszt

A funkció egyetlen, tisztán logikai darabja a Galéria dátumtartomány-szűrője: [date-range-filter.spec.ts](../app/backend/src/files/date-range-filter.spec.ts), 5 teszt – üres szűrő paraméterek nélkül, csak alsó/csak felső/mindkét határ, és a `takenAt IS NULL` ág helyes felépítése. A cím- és műfaj-szűrés, illetve a `takenAt` tényleges EXIF-kiolvasása és eltárolása elválaszthatatlanul az adatbázishoz/fájlrendszerhez kötött, ezért ezeket a lenti API-tesztek fedik le – ugyanaz a döntés, mint a médiakönyvtár szkennelésénél (10.8 alfejezet) és a Drive-funkcióknál (12.9 alfejezet).

### API-teszt a futó rendszeren

A `kontextualis_kereses_teszt.sh` – a korábbi fejezetek `curl`-alapú integrációs szkriptjeihez (10.8, 12.9 alfejezet) hasonló, egyszer használt tesztfelhasználókkal dolgozó bash szkript – a valódi Docker-összeállítás ellen igazolja a teljes láncot:

| Ellenőrzött viselkedés | Eredmény |
|---|---|
| Kép feltöltése, majd a háttérben az EXIF felvételi idő detektálása | ✅ |
| Dátumtartomány-szűrő megtalálja a tartományba eső EXIF-dátumú képet | ✅ |
| Dátumtartományon kívül nincs találat | ✅ |
| Névtöredék-szűrő (Galéria) | ✅ |
| EXIF nélküli kép a feltöltés (mai) dátumára esik vissza | ✅ |
| Globális keresés (Fájlok) megtalálja a mappát | ✅ |
| Fájltalálat tartalmazza a `folderId` mezőt | ✅ |
| Műfaj-lehetőséglista rendezett és a könyvtár tartalmát tükrözi | ✅ |
| Cím-szűrő (Filmek) egyetlen találatot ad | ✅ |
| Műfaj-szűrő (Filmek) a megfelelő címet adja | ✅ |
| **Összesen** | **✅ 10/10** |

A cím- és műfaj-szűrő teszteléséhez a `MediaTitle` rekordokat közvetlen SQL-lel hoztam létre, valódi OMDb-hívás nélkül – ugyanaz a dokumentált döntés, mint amit a médiakönyvtár tesztjei is követnek (10.8 alfejezet): egy éles, hálózatfüggő OMDb-hívásra épülő teszt nem lenne sem gyors, sem determinisztikus, sem a napi kvótával összeegyeztethető.

### Böngészős (Playwright) tesztek

![A Fájlok fejlécébe épített keresőpanel](kepek/17-kereses.png)

A funkció tesztje ([kontextualis-kereses.spec.ts](../app/frontend/e2e/kontextualis-kereses.spec.ts)) mindhárom oldalt lefedi:

| Teszt | Eredmény |
|---|---|
| Fájlok – a fejlécbe épített keresőmező mappát és fájlt is megtalál | ✅ |
| Galéria – felvételi dátumtartomány szerint szűrhető | ✅ |
| Filmek – cím szerint szűrhető a könyvtár fejlécéből | ✅ |
| **Összesen** | **✅ 3/3** |

![Galéria: dátumtartományra szűkített nézet](kepek/17-galeria-datumszuro.png)

A Galéria tesztje a már meglévő, EXIF-adattal ellátott `nyaralas-balaton.jpg` tesztfixtúrát (11.9 alfejezet) és egy EXIF nélküli képet használ, valós dátumtartomány-szűréssel – nincs szükség hálózati függőségre vagy mock-adatra, mert az EXIF-kiolvasás teljesen helyben, a `sharp`/`exif-reader` csomagokkal történik. A műfaj-szűrő böngészős tesztje **szándékosan nem** része ennek a fájlnak, ugyanazon okból, mint amiért az API-teszt sem hálózaton keresztül szerzi a műfaj-adatot (lásd fent) – a cím-szűrő böngészős tesztje ugyanakkor önmagában is igazolja, hogy a szűrő-mechanizmus és a felület helyesen működik, a valós adatforrás (OMDb vagy SQL-lel szimulált) ettől független.

![Filmek: cím szerint szűkített nézet](kepek/17-filmek-cimszuro.png)

A három új teszt a korábbi fejezetek böngészős tesztjeivel együtt, egyetlen közös, mind a 29 tesztet egymás után lefuttató menetben is hibátlanul lefut (16. fejezet).

## 14.5 Fejlesztés közben feltárt problémák

- **Téves feltételezés a fájlnév-elemző címformázásáról.** A Filmek cím-szűrő tesztjének megírásakor abból indultam ki, hogy a `filename-parser.ts` a kötőjeleket szóközre cseréli (pl. `regi-kamera.mov` → „Regi Kamera”) – ez alapján írtam az első teszt-asszerciókat. A teszt lefutáskor nem talált egyetlen elemet sem a várt `/regi kamera/i` mintával. Egy közvetlen `curl`-lekérdezéssel a `GET /libraries/:id/titles` végpontre kiderült, hogy a valódi cím „regi-kamera” – a fájlnév-normalizálás a kiadási jelöléseket (felbontás, kódolás, hangcsatorna) és a szögletes/kapcsos zárójeles címkéket eltávolítja, a pontokat, aláhúzásokat és pluszjeleket szóközre cseréli, a kötőjeleket viszont nem. A tesztet a tényleges viselkedéshez igazítottam; a `filename-parser.ts`-t nem, mert a „regi-kamera” forma is olvasható, és a viselkedés megváltoztatása a 10. fejezetben már lezárt, tesztelt logikát érintette volna.
- **Windows `curl` és a meghajtóbetűs elérési utak `-F` paraméterben.** A backend API közvetlen teszteléséhez írt szkriptek (`curl -F "file=@/d/szakdoga/..."`) rendszeresen `curl: (26) Failed to open/read local data from file/application` hibával futottak, annak ellenére, hogy a fájl valóban létezett a megadott helyen – a Git Bash-es, MSYS-stílusú `/d/...` elérési út a `-F` paraméteren belül, a `;type=...` MIME-típus jelöléssel együtt nem értelmeződött helyesen a Windows-natív `curl.exe`-ben. A javítás a Windows-natív `D:\szakdoga\...` alakú elérési út használata volt ugyanabban a paraméterben – ez a jelenség kizárólag a fejlesztői gép Windows/Git Bash kombinációjának sajátossága, az alkalmazást nem érinti.

## 14.6 Korlátozások

- **A Fájlok keresőpanelje nem lapozható.** Típusonként (mappa/fájl) legfeljebb 20-20 találatot mutat, ennél több egyidejű találat esetén a felhasználónak pontosabb keresőszóra van szüksége – dokumentált egyszerűsítés, lásd 14.2 alfejezet.
- **Nincs visszamenőleges EXIF-kiolvasás.** A `takenAt` csak az e fejezet után feltöltött fényképeknél töltődik ki; a korábban feltöltött fényképek a feltöltésük dátuma szerint szűrhetők, nem a valódi felvételi dátumuk szerint (14.2 alfejezet).
- **A Galéria hónap szerinti csoportosítása nem követi a dátumszűrőt** – továbbra is a feltöltés, nem a felvétel ideje szerint csoportosít (14.3 alfejezet).
- **A műfaj-szűrő csak pontos egyezést támogat**, nem részleges/több műfajra egyszerre szűrést (pl. „akció ÉS vígjáték”) – egy adott pillanatban egyetlen műfaj választható a legördülőből.
- **A keresés hatókör-korlátozása változatlan** (12.8 alfejezet): a saját és a közvetlenül megosztott tartalomra terjed ki, egy megosztott mappa mélyebb tartalmára nem.
- **Könyvtárváltáskor a Filmek/Sorozatok szűrője két lekérdezést indít** (egyet a régi, egyet az új, üres szűrővel) – ártalmatlan, de nem optimális mellékhatása annak, hogy a szűrő-visszaállítás és a könyvtár-váltás két különálló `effect`-ben történik.

## 14.7 Következő lépés

A dolgozat funkcionális köre ezzel lezárul – a 3. fejezetben rögzített 43 funkcionális követelményből (FR-1–FR-43) 42 elkészült; egyedül a nyilvános megosztási link (FR-6) maradt el. A 15. fejezet a teljes rendszer konténerizációját (Docker Compose, nginx reverse proxy) mutatja be összefüggően. A 16. fejezet a tesztelési stratégiát foglalja össze. A 17., záró fejezet a teljes útvonalat összegzi, a követelményspecifikációval szembeállítva, és kijelöli a tudatosan vállalt korlátozásokból következő továbbfejlesztési lehetőségeket.
