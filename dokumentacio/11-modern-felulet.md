# 11. Modern felhasználói felület: helyi menü, fájlinformációk és médianézegető

## 11.1 Áttekintés és lefedett követelmények

A 9. és 10. fejezetben elkészült felület minden funkciót biztosított, a napi használat során azonban három gyenge pontja vált nyilvánvalóvá:

- A fájlműveletek (átnevezés, letöltés, törlés) egy csak egérmutatásra megjelenő „⋮” gomb mögött voltak, ezért könnyű volt nem észrevenni őket.
- Egy fájlról a nevén és a méretén kívül semmilyen adat nem volt elérhető.
- A nézegető nem tudott nagyítani, a nagyított képet mozgatni, és a fájlok között csak nyilakkal lehetett lépkedni.

Ezekből született a 3. fejezetben rögzített FR-27–FR-32 követelménycsoport, amelynek megvalósítását ez a fejezet dokumentálja.

| Azon. | Követelmény | Megvalósítja |
|---|---|---|
| FR-27 | Műveletek jobb kattintásos helyi menüből, érintőképernyőn „⋯” gombbal | `ContextMenu`, `useEntryActions`, `EntryTile` |
| FR-28 | Fájl és mappa törlése megerősítéssel, mappánál a tartalom összesítésével | `ConfirmDialog`, `useEntryActions`, `GET /folders/:id/details` |
| FR-29 | Részletes fájl- és mappainformációk, EXIF-adatok, videó technikai adatai | `InfoPanel`, `GET /files/:id/details`, `media-metadata.ts`, `file-type.ts` |
| FR-30 | Nagyítható, mozgatható, lapozható nézegető információs panellel és törléssel | `MediaViewer`, `ZoomableImage` |
| FR-31 | Gyorsbillentyűk a fájlokon és a lejátszóban | `useEntryActions`, `MediaViewer`, `VideoPlayer` |
| FR-32 | Egységes, modern vizuális nyelv világos és sötét témában | design-tokenek (`globals.css`), `components/ui/`, `AppShell` |

A munka túlnyomó része a frontendet érinti. A backend két új, csak olvasó végponttal bővült (fájl- és mappainformációk), és egy meglévő hibája is javításra került (11.3 alfejezet). A 9. fejezetben leírt adatbetöltési és munkamenet-kezelési megoldások (API-kliens, token-frissítés, `AuthGuard`) változatlanok maradtak.

A frontend szerkezete a következőképpen alakult:

| Terület | Új vagy átírt komponens | Szerep |
|---|---|---|
| Alapelemek | `components/ui/Button`, `ContextMenu`, `Dialog`, `Toast`, `AuthLayout` | Újrafelhasználható, a design-tokenekre épülő építőelemek |
| Keret | `AppShell` | Oldalsávos navigáció, mobilon behúzható menü (a korábbi `AppHeader` helyett) |
| Fájlműveletek | `components/files/useEntryActions`, `EntryTile`, `FolderBrowser` | Helyi menü, átnevezés, törlés, információ – közös logikával |
| Információk | `InfoPanel`, `FilePreview` | Részletes adatok, egységes fájl-előnézet |
| Médiafogyasztás | `MediaViewer`, `VideoPlayer`, `MediaLibraryGrid` | Új nézegető (a korábbi `FileViewerModal` helyett), lejátszó, galéria |

![A fájlböngésző az új felülettel](kepek/11-fajlbongeszo.png)

## 11.2 Design-rendszer és alkalmazáskeret

### Szerep szerinti design-tokenek

A korábbi komponensek nyers színeket használtak (pl. `border-zinc-200 dark:border-zinc-800`), és minden elemhez külön sötét változatot kellett írni. Az új felület **szerep szerinti tokenekre** épül: a komponensek azt fejezik ki, hogy egy szín *mire való* (felület, elválasztó vonal, halvány szöveg, kiemelés), nem pedig azt, hogy milyen árnyalat. A tényleges értékeket a `globals.css` egyetlen helyen, CSS-változókként adja meg, és a sötét téma kizárólag ezeknek az értékét írja felül:

| Token | Szerep | Világos | Sötét |
|---|---|---|---|
| `background` | Az oldal háttere | `#f6f6f8` | `#09090b` |
| `surface` | Kártyák, panelek, menük | `#ffffff` | `#131316` |
| `surface-muted` / `surface-hover` | Beviteli mezők / kijelölés, hover | `#f1f1f4` / `#ebebef` | `#1a1a1e` / `#232328` |
| `line` | Keretek, elválasztók | `#e3e3e8` | `#28282e` |
| `foreground` / `muted` | Elsődleges / másodlagos szöveg | `#18181b` / `#71717a` | `#f4f4f5` / `#a1a1aa` |
| `accent` | Kiemelés, elsődleges gomb, fókusz | `#4f46e5` | `#818cf8` |
| `danger` | Visszafordíthatatlan műveletek | `#dc2626` | `#f87171` |

A Tailwind CSS 4 `@theme inline` direktívája ezekből a változókból segédosztályokat képez (`bg-surface`, `border-line`, `text-muted`), amelyek átlátszósági módosítóval is használhatók (`bg-accent/15`). A kiemelő színhez tartozó szövegszín is token (`accent-foreground`): sötét témában a világos indigó gombon a fehér felirat kontrasztja gyenge lenne, ezért ott sötét feliratot kap.

Az alapstílusok (a törzs betűtípusa, a fókuszkeret, a kijelölés színe) szándékosan a `@layer base` rétegbe kerültek. Réteg nélkül a CSS-kaszkádban erősebbek lennének a Tailwind segédosztályainál, így például egy `outline-none` nem tudná felülírni a globális fókuszkeretet. Az animációk (menü beúszása, panel becsúszása, értesítés megjelenése) rövidek (150–240 ms), és a `prefers-reduced-motion` beállítást követve kikapcsolnak azoknál, akik a rendszerükben a mozgáscsökkentést kérik.

### Egy régi hiba: a betöltött, de nem használt betűtípus

A tervezés közben derült ki, hogy az alkalmazás a projekt létrehozása óta Arial betűtípussal jelent meg. A `create-next-app` sablon betölti a Geist betűcsaládot (`next/font/google`), a mellé generált `globals.css` viszont a törzsre `font-family: Arial, Helvetica, sans-serif` szabályt állít, amely felülírja azt. A betűtípus így letöltődött, de soha nem jelent meg. A javítás a törzs betűtípusát a Geist változójára állítja; a latin-ext karakterkészlet is betöltésre kerül a magyar ékezetes betűk miatt.

### Alkalmazáskeret

A korábbi vízszintes fejléc öt menüponttal és a felhasználói blokkal mobilon már nem fért ki egy sorban. Az új `AppShell` asztali nézetben állandó bal oldali navigációs sávot, keskeny kijelzőn felső sávot és behúzható menüt ad. Ez utóbbi Escape-re, háttérkattintásra és menüpont választásakor bezárul. Az aktív oldalt a sáv vizuálisan és `aria-current="page"` attribútummal is jelöli, így a képernyőolvasók is felolvassák. A mozi-oldalakon (10. fejezet) az oldalsáv a mindig sötét megjelenéshez igazodik.

A bejelentkezési és a regisztrációs oldal közös keretet kapott (`AuthLayout`): középre igazított kártya, címkével összekötött beviteli mezők, a regisztrációnál a formai szabályokat előre jelző segédszövegek.

![Bejelentkezés](kepek/11-bejelentkezes.png)

## 11.3 Fájl- és mappainformációk

### Két új végpont

| Végpont | Jogosultság | Tartalom |
|---|---|---|
| `GET /files/:id/details` | `VIEW` a fájlon | Név, kiterjesztés, típus és típusnév, MIME-típus, méret, feltöltés és módosítás ideje, a tartalmazó mappa teljes útvonala, tulajdonos; képnél felbontás és EXIF-adatok, videónál és hangnál hossz, felbontás, kodekek, képfrekvencia, hangsávok száma, bitráta |
| `GET /folders/:id/details` | `VIEW` a mappán | Név, létrehozás és módosítás ideje, útvonal, tulajdonos, a teljes részfa almappáinak és fájljainak száma, teljes mérete |

A médiakönyvtárral (10.5 alfejezet) ellentétben ezek a végpontok megosztható erőforrásokat érintenek, ezért a 7. fejezetben bevezetett `ResourceAccessGuard` ellenőrzi őket, ugyanúgy, mint a letöltést és a streamelést.

### Tervezési döntés: kiolvasás lekérdezéskor, nem feltöltéskor

A felbontás, a videóhossz vagy az EXIF-adatok kétféleképpen állhatnak elő: feltöltéskor kiolvasva és adatbázisban tárolva, vagy a panel megnyitásakor a fájlból kiolvasva.

| Szempont | Tárolás feltöltéskor | Kiolvasás lekérdezéskor (választott) |
|---|---|---|
| Adatbázis-séma | Új oszlopok, migráció | Változatlan |
| Korábban feltöltött fájlok | Utólagos feldolgozás kell | Azonnal teljes információ |
| Konzisztencia | A fájl és a tárolt adat eltérhet | Mindig a fájl tényleges tartalma |
| Válaszidő | Egyetlen adatbázis-lekérdezés | Fejléc-olvasás minden megnyitáskor |

A döntés a válaszidő mérésén alapult. A képeknél a `sharp` és a videóknál az `ffprobe` is csak a fájl fejlécét olvassa, a teljes tartalmat nem. A 11.9 alfejezetben leírt mérés szerint a teljes kérés – jogosultság-ellenőrzéssel, útvonal-lekérdezéssel és fejléc-olvasással együtt – képnél kb. 10–20 ms, videónál kb. 50–70 ms (tíz kérés átlaga; több mérés alapján, az értékek a gép terheltségétől függően ingadoznak). Egy ritkán megnyitott panelnél ez nem indokolja a tárolt redundanciát és a migrációt.

### Típusleírás: MIME-típus vagy kiterjesztés?

A `File.mimeType` a böngésző által feltöltéskor küldött érték. Képeknél és a gyakori videóformátumoknál megbízható, számos más típusnál viszont a böngészők a semmitmondó `application/octet-stream`-et küldik – jellemzően `.mkv`-nél, `.srt`-nél és `.heic`-nél. A `describeFileType` ([file-type.ts](../app/backend/src/files/file-type.ts)) ezért kettős szabályt követ: kép-, videó- és hang-MIME esetén a MIME-típusnak hisz, minden más esetben a kiterjesztésnek. Így egy `text/plain`-ként érkező `.srt` is feliratként jelenik meg. A típusnév magyar és emberi olvasatú: „JPG-kép”, „MKV-videó”, „PDF-dokumentum”, ismeretlen kiterjesztésnél „XYZ-fájl”.

Két apró, de tanulságos részlet:

- A kiterjesztés-táblázat `Map`, nem objektumliterál. Egy `furcsa.constructor` nevű fájl kiterjesztése egy sima objektumon a prototípus-lánc `constructor` függvényét adná vissza; ezt unit teszt rögzíti.
- A kiterjesztés formai szabálya megegyezik a `StorageService.buildKey` whitelist-jével (8. fejezet), így egy „Szerződés. Végleges változat” nevű fájl nem kap szóközös, értelmetlen kiterjesztést.

### Technikai adatok és EXIF

A kiolvasást a [media-metadata.ts](../app/backend/src/media/media-metadata.ts) végzi. Képeknél a `sharp` adja a felbontást és a nyers EXIF-blokkot, amelyet az `exif-reader` csomag bont mezőkre (fényképezőgép gyártója és típusa, felvétel ideje). Videóknál és hangfájloknál az `ffprobe` – ugyanazon a `fluent-ffmpeg` csomagon keresztül, amelyet a 8. fejezet a miniatűrökhöz használ – a konténer és a streamek adatait adja. A megvalósítás több, a gyakorlatban előforduló csapdát is kezel:

- **Elforgatott fotók.** A telefonnal állva készített kép fekvő pixeladatokkal és egy „forgasd el 90°-kal” EXIF-jelöléssel (orientáció 5–8) tárolódik. A megjelenített felbontáshoz ilyenkor a szélesség és a magasság felcserélendő, különben egy álló fotó fekvőként szerepelne.
- **Albumborító hangfájlban.** Egy MP3 beágyazott borítója az `ffprobe` szerint „video” stream; hangfájlnál ezért a kód nem ebből veszi a felbontást.
- **Tört képfrekvencia.** Az `ffprobe` a képfrekvenciát tört alakban adja (NTSC-nél `30000/1001`), amit a kód két tizedesre kerekít (29,97 fps).
- **Hibatűrés.** Sérült, nem támogatott (pl. libheif nélküli HEIC) vagy olvashatatlan fájlnál a függvény nem dob kivételt, csak üres eredményt ad. A panel ilyenkor a technikai adatok nélkül, de a név, méret és dátum adatokkal megjelenik.

### Az EXIF-idő időzóna-csapdája

Az EXIF felvételi idő **falióra-idő időzóna nélkül**: a fényképezőgép azt rögzíti, hogy „2024:07:15 14:32:10”, de azt nem, hogy melyik időzónában. Az `exif-reader` ezt JavaScript `Date`-ként UTC időpontnak értelmezi. Ha a backend ezt a szokásos módon, `Z` utótaggal adná át, egy budapesti böngésző nyári időszámításban két órával később, 16:32-ként jelenítené meg.

A megoldás mindkét oldalt érinti. A backend a felvételi időt szándékosan időzóna-jelölés nélkül adja át (`"2024-07-15T14:32:10"`). A frontend `formatNaiveDateTime` függvénye pedig nem a `Date` karakterlánc-értelmezőjére bízza, hanem kézzel, helyi időként állítja össze a dátumot. Így a megjelenített óra a böngésző időzónájától függetlenül mindig megegyezik a fényképezőgépen beállítottal. A böngészős teszt ezt budapesti időzónájú böngészővel ellenőrzi.

### Mappaútvonal és mappa-összesítés

A „Hely” sorban a tartalmazó mappa teljes útvonala jelenik meg, kattintható hivatkozásokként. A naiv megoldás egy N mélységű mappánál N egymás utáni lekérdezést igényelne; a `loadFolderPath` ([folder-path.ts](../app/backend/src/common/folder-path.ts)) ehelyett egyetlen, felfelé haladó rekurzív CTE-lekérdezést futtat. A mappainformáció a teljes részfa almappáinak és fájljainak számát, valamint összméretét ugyanazzal a lefelé haladó részfa-bejárással számítja, amelyet a mappa törlése is használ (8. fejezet). Az eredmények explicit típuskonverziót kapnak (`::int`, illetve a méret `::text`): a PostgreSQL `count` függvénye 64 bites egészet, a `sum` pedig tetszőleges pontosságú számot ad vissza, amelyet a Prisma `BigInt`-ként, illetve `Decimal`-ként képezne le, és ezek JSON-ná nem szerializálhatók közvetlenül.

### Egy javított hiba: a „Módosítva” időpont

A panel tervezésekor derült ki, hogy a „Módosítva” időpont gyakorlatilag minden fájlnál pár másodperccel a feltöltés után lenne, akkor is, ha a fájlt soha nem nevezték át. A Prisma `@updatedAt` mezője ugyanis minden `update` hívásnál frissül, és a feltöltés után a háttérben lefutó miniatűr-generálás és hangsáv-detektálás (8. fejezet) is `update`-tel írja vissza az eredményét. A két háttérfolyamat ezért most nyers SQL `UPDATE` utasítással ír, amely a `@updatedAt` mezőt nem érinti. Így a „Módosítva” időpont valóban a felhasználói módosításokat (átnevezés, áthelyezés) jelzi. A korábban feltöltött fájloknál a hibás érték már az adatbázisban van; ezeknél a frontend a feltöltés utáni első perc „módosítását” nem tekinti felhasználói módosításnak.

### Az információs panel

![Információs panel EXIF-adatokkal](kepek/11-informacios-panel.png)

A panel ([InfoPanel.tsx](../app/frontend/src/components/InfoPanel.tsx)) jobb oldalról úszik be, és szakaszokra bontva mutatja az adatokat: általános adatok, dátumok, valamint a típustól függően kép-, videó- vagy hangadatok. Betöltés közben a sorok helyén vázlat (skeleton) jelenik meg. A panel önállóan és a nézegetőbe ágyazva is használható. Ez utóbbi esetben lapozáskor a célpont változik, ezért a panel csak akkor jeleníti meg a betöltött adatokat, ha azok az éppen látható fájlhoz tartoznak – különben egy gyors lapozásnál egy pillanatra az előző fájl adatai látszanának az újé mellett. A folyamat szekvenciáját a [fajlinformacio-folyamat.mmd](diagrams/fajlinformacio-folyamat.mmd) diagram mutatja.

## 11.4 Helyi menü

![Helyi menü egy fájlon](kepek/11-helyi-menu.png)

### Egy menü, három megnyitási mód

A `useContextMenu` hook ([ContextMenu.tsx](../app/frontend/src/components/ui/ContextMenu.tsx)) egyszerre egyetlen menüpéldányt kezel; egy új menü megnyitása a korábbit automatikusan lecseréli. Ugyanaz a menü háromféleképpen nyitható meg:

- **Jobb kattintással.** A menü a kurzor helyén nyílik meg.
- **Billentyűzetről** (a helyi menü billentyűvel vagy Shift+F10-zel). Ez is `contextmenu` eseményt vált ki, a böngészők azonban ilyenkor jellemzően (0, 0) koordinátát adnak. A kód ezt felismeri, és a menüt a kiváltó elemhez igazítja.
- **Érintőképernyőn** a „⋯” gombbal, mert ott nincs jobb kattintás. A gomb asztali nézetben csak egérmutatásra jelenik meg, a `@media (hover: none)` feltétellel viszont érintőképernyős eszközökön mindig látható. A menü ilyenkor a gomb alá, jobbra igazítva nyílik.

### Pozicionálás és egy teszt által feltárt hiba

A menü mérete csak a DOM-ba kerülés után ismert, ezért a helyzetét egy `useLayoutEffect` számolja ki, még a kirajzolás előtt. Ha a menü a kattintás helyén kilógna a nézetből, a kurzor másik oldalára nyílik, a végeredményt pedig a nézetablak széleihez képest 8 képpontos margóval korlátozza. A helyzetet a kód közvetlenül a DOM-elem stílusába írja. Ez állapotfrissítéssel járó extra renderelés nélkül történik, és a menü a pozicionálásig láthatatlan, így nem „ugrik” a helyére.

Az első változat a menü méretét a `getBoundingClientRect()` függvénnyel mérte. A böngészős teszt (11.9 alfejezet) kimutatta, hogy a képernyő jobb alsó sarkában nyitott menü 0,62 képponttal kilóg a nézetből. Az ok: a menü beúszó animációja `scale(0.96)` transzformációval indul, a `getBoundingClientRect()` pedig a transzformált, tehát kicsinyített méretet adja. A 216 képpont széles menüt a számítás 207 képpontosnak látta, így a jobb széle pontosan 0,62 képponttal a megengedett határon túlra került. A javítás a transzformációtól független `offsetWidth` és `offsetHeight` értéket használja.

### Akadálymentesség és billentyűzetes kezelés

A menü a WAI-ARIA menü-mintát követi:

- **Szerepkörök:** `role="menu"`, `menuitem` és `separator`. A menü akadálymentes neve a kiválasztott elem neve.
- **Fókusz megnyitáskor:** az első menüpontra kerül.
- **Navigáció:** a nyilak, a Home és az End között léptet; az egérmutatás is áthelyezi a fókuszt, így mindig egyetlen kiemelt menüpont van.
- **Bezárás:** Escape és Tab zárja be, de bezárul a menün kívüli kattintásra, görgetésre, átméretezésre és az ablak fókuszvesztésére is.
- **Fókusz visszaadása:** bezáráskor a fókusz visszakerül oda, ahonnan a menüt megnyitották.

Az Escape-figyelő rögzítő (capture) fázisban fut és leállítja az esemény továbbterjedését. Ugyanezt a mintát követik a párbeszédablakok és az információs panel is. Enélkül egy, a nézegetőben megnyitott menü bezárásakor ugyanaz az Escape a nézegetőt is bezárná.

### A menü tartalma és a gyorsbillentyűk

| Hol | Menüpontok |
|---|---|
| Fájl | Megnyitás (Enter), Letöltés, Átnevezés (F2), Információ (I), Törlés (Del) |
| Mappa | Megnyitás (Enter), Átnevezés (F2), Információ (I), Törlés (Del) |
| Üres terület egy mappában | Új mappa, Fájlok feltöltése, Mappa információi |

A menüben feltüntetett gyorsbillentyűk nem csak címkék: a fókuszált fájlon vagy mappán ténylegesen működnek, így a menü egyben meg is tanítja őket. Amíg egy elemen nyitva van a menü, az elem kiemelt keretet kap, hogy egyértelmű legyen, melyik elemre vonatkozik.

## 11.5 Fájlműveletek: átnevezés, törlés, visszajelzés

### Közös logika

A fájlböngésző és a galéria ugyanazokat a műveleteket kínálja. A `useEntryActions` hook ([useEntryActions.tsx](../app/frontend/src/components/files/useEntryActions.tsx)) ezért egy helyen tartalmazza a menü összeállítását, a gyorsbillentyűket, a párbeszédablakok állapotát és az API-hívásokat. A hívó komponens csak a saját listáját frissíti a sikeres művelet után, újratöltés nélkül.

### Átnevezés

Az átnevező ablak fájlnál csak a kiterjesztés előtti részt jelöli ki. Az azonnal elkezdett gépelés így az alapnevet cseréli, a kiterjesztés megmarad – ugyanúgy, ahogy a Windows Intéző és a macOS Finder is teszi. Ha a név nem változott, az ablak kérés küldése nélkül bezárul.

### Törlés

![Mappa törlésének megerősítése a tartalom összesítésével](kepek/11-mappa-torles.png)

A törlés visszafordíthatatlan: a rendszerben nincs lomtár, és a fájl a tárolóból is azonnal törlődik (8. fejezet). A megerősítő ablak ezért két szempontból is óvatos:

- A fókusz nyitáskor a **„Mégse”** gombra kerül, nem a törlésre, így egy reflexből leütött Enter nem töröl.
- Mappánál az ablak megnyitásakor a mappainformációs végpontról összesítés töltődik be, például: „Vele együtt törlődik 12 fájl és 3 almappa (1,2 GB)”. Az összesítő betöltése nem blokkolja az ablakot; ha nem érkezik meg, a törlés enélkül is végrehajtható.

A nézegetőből indított törlés után a nézegető nem záródik be, hanem a szomszédos fájlra lép (11.6 alfejezet).

### Letöltés és visszajelzések

A letöltés egy ideiglenes, programozottan „megkattintott” hivatkozással történik. A backend `Content-Disposition: attachment` fejléccel válaszol, így a böngésző nem hagyja el az oldalt.

A műveletek eredményéről rövid értesítések (toast) tájékoztatnak, a korábbi, az oldal tetején megjelenő és kézzel eltüntetendő hibasávok helyett:

- **Megjelenés:** az értesítések `aria-live` régióban jelennek meg, így a képernyőolvasók is felolvassák őket; egyszerre legfeljebb négy látható.
- **Időtartam:** a hibaüzenet tovább marad látható (6,5 s a 3,5 s helyett), mert azt a felhasználónak el is kell olvasnia.
- **Feltöltés:** egy több fájlos feltöltés a köteg végén egyetlen összesítő értesítést ad („12 fájl feltöltve”), nem fájlonként egyet.

A párbeszédablakok egységes kerete (`DialogShell`) `role="dialog"` és `aria-modal` jelöléssel, a címhez és a leíráshoz kötött akadálymentes névvel készül. Háttérkattintásra a `mousedown`, nem a `click` eseményre záródik: egy beviteli mezőben elkezdett, a háttéren véget érő szövegkijelölés így nem zárja be véletlenül az ablakot.

## 11.6 Médianézegető és videólejátszó

![A nézegető beágyazott információs panellel és bélyegképsávval](kepek/11-nezegeto.png)

### Felépítés

A `MediaViewer` ([MediaViewer.tsx](../app/frontend/src/components/MediaViewer.tsx)) teljes képernyős, sötét felület:

- **Felül:** műveletsáv (bezárás, fájlnév, sorszám, letöltés, információ, törlés).
- **Oldalt:** lapozó gombok.
- **Alul:** bélyegképsáv, amelyben az aktuális elem mindig középre görgetődik.
- **Információs panel:** asztali nézetben oldalsó oszlopként, mobilon a képre úszva jelenik meg.

A nézegető **vezérelt komponens**: az aktuális indexet a hívó tárolja. Ez teszi lehetővé, hogy a nézegetőből törölt fájl után a hívó a listájából eltávolítsa az elemet, és a nézegető a szomszédos fájlra lépjen. A galériában így lehet a lista végén automatikusan betölteni a következő oldalt is.

A nézegető megnyitásakor az oldal görgetése letiltódik, a szomszédos képek pedig előtöltődnek, így lapozáskor a következő kép azonnal megjelenik.

### Nagyítás és mozgatás

A nagyítás a kurzor körül történik: a kurzor alatti képpont a nagyítás után is a kurzor alatt marad. Legyen `t` a kép eltolása, `s` a nagyítás mértéke, és `p` a kurzor helye a nézet középpontjához képest. A kép egy `q` pontja a képernyőn a `t + s·q` helyre kerül; a kurzor alatti pont tehát `q = (p − t)/s`. Ha ennek az új `s'` nagyításnál is `p`-re kell esnie, az új eltolás:

```
t' = p − (p − t) · s'/s
```

Az eltolás úgy van korlátozva, hogy a kép széle ne legyen beljebb húzható a nézet szélénél. Ha a kép nagyított szélessége `w·s`, a nézeté `W`, a megengedett eltolás `±max(0, (w·s − W)/2)`, függőlegesen ugyanígy. A kép méretét a kód itt is az `offsetWidth` értékből veszi, amelyet a CSS-transzformáció nem befolyásol.

| Bemenet | Művelet |
|---|---|
| Görgő / érintőpad-csippentés | Nagyítás a kurzor körül |
| Dupla kattintás / dupla koppintás | 2,5× nagyítás a pont körül, illetve visszaállítás |
| Húzás (nagyított képen) | Mozgatás |
| Két ujjas csippentés | Nagyítás a két ujj középpontja körül |
| Vízszintes húzás (nagyítás nélkül) | Lapozás |
| `+` / `−` / `0`, illetve a lebegő nagyítósáv | Nagyítás, kicsinyítés, visszaállítás |

Három megvalósítási részlet igényelt külön figyelmet:

- **Görgő.** A React `onWheel` eseménykezelője passzív, abban a böngésző alapértelmezett görgetése nem tiltható le. A görgős nagyítás ezért natív, `{ passive: false }` beállítású figyelőt használ.
- **Dupla koppintás.** Érintésnél a böngésző nem küld `dblclick` eseményt, ezért a kód két, 300 ms-on belüli koppintásból maga ismeri fel.
- **Animáció.** A kép transzformációja gombbal vagy dupla kattintással rövid animációval változik, húzás és csippentés közben viszont animáció nélkül, különben a kép késve követné az ujjat.

### Billentyűk: kié a nyíl?

A nézegető és a videólejátszó is figyeli a billentyűzetet, és a nyilak mindkettőnek hasznosak lennének. A felelősség megosztása:

- Képeknél a **←/→** lapoz.
- Videónál a nyilakat a lejátszó kapja (5 másodperces tekerés); ott a lapozás a gombokkal és a bélyegképsávval érhető el.

Az ütközést az események sorrendje oldja fel. A gyermekkomponens (lejátszó) figyelője korábban regisztrálódik, ezért előbb fut, és a kezelt billentyűknél `preventDefault()`-ot hív; a nézegető a már kezelt eseményeket figyelmen kívül hagyja.

### A videólejátszó továbbfejlesztése

![A továbbfejlesztett videólejátszó](kepek/11-videolejatszo.png)

A 9.14 alfejezetben készült egyedi lejátszó (hangsáv-váltás, feliratok) megmaradt, és három területen fejlődött:

- **Megjelenés.** A lejátszó új vezérlősávot kapott: vékony, egérmutatásra vastagodó idősáv a pufferelt rész jelzésével, kerekített gombok, almenüs beállítások. Szünetben középen nagy lejátszás gomb jelenik meg; ez akkor is megmutatja a teendőt, ha a böngésző a hangos automatikus lejátszást letiltja.
- **Állapotkezelés.** A lejátszó állapota (hangerő, némítás, sebesség) a `<video>` elem saját eseményeiből (`volumechange`, `ratechange`) származik. Így a gombok és a gyorsbillentyűk ugyanazon a forráson keresztül frissítik a felületet, és nem tudnak elcsúszni egymástól.
- **Gyorsbillentyűk** – a megszokott, YouTube-szerű kiosztással:

| Billentyű | Művelet |
|---|---|
| Szóköz / K | Lejátszás, szünet |
| ← / → | Tekerés 5 másodperccel |
| J / L | Tekerés 10 másodperccel |
| ↑ / ↓ | Hangerő |
| M | Némítás |
| F | Teljes képernyő |
| C | Felirat be/ki |

Egy fókuszált gombon a szóköz a gombot „nyomja meg”; ilyenkor a lejátszó a szóközt nem kezeli, különben a lejátszás kétszer váltana, vagyis látszólag semmi sem történne.

## 11.7 Fájlböngésző és galéria

A fájlböngésző a mappákat és a fájlokat külön szakaszban mutatja. A mappák tömör, egysoros kártyák, a fájlok előnézetes kártyák a méretükkel és a feltöltés dátumával. A listanézet fejléces, oszlopos elrendezést kapott (név, méret, létrehozás). A választott nézetet a böngésző megjegyzi.

A fájlok az oldal bármely pontjára behúzhatók. A behúzás jelzése egy számlálóra épül, mert a `dragenter` és a `dragleave` minden gyermekelem határán is kiváltódik: egyszerű logikai kapcsolóval a jelzés húzás közben villogna. Az üres mappa és a még mappa nélküli felhasználó a következő lépést felajánló üres állapotot lát. Betöltés közben a tartalom helyén vázlat jelenik meg, és a feltöltés utáni frissítés a háttérben, töltőanimáció nélkül fut.

![Galéria havi csoportosítással](kepek/11-galeria.png)

A galéria a fényképeket hónapok szerint csoportosítja, a hónap neve görgetéskor a lap tetején marad. A Galéria a listát a feltöltés ideje szerint csökkenő sorrendben kéri le (`sortBy=createdAt&sortDir=desc`), így az egy hónapba eső elemek egymás után következnek, és a csoportosítás egyetlen lineáris bejárással elvégezhető. A galéria csempéin ugyanaz a helyi menü érhető el, mint a fájlböngészőben.

A galéria fejlécébe a 14. fejezetben egy névtöredék- és felvételi dátumtartomány-szűrő is bekerült; a hónap szerinti csoportosítás ettől független maradt (lásd 14.2 alfejezet).

## 11.8 Reszponzivitás, sötét téma és akadálymentesség

![Sötét téma](kepek/11-sotet-tema.png)

A felület a rendszer világos vagy sötét beállítását követi; a sötét téma a design-tokenek miatt minden komponensen külön munka nélkül érvényesül. Keskeny kijelzőn az oldalsáv behúzható menüvé alakul, a „⋯” gombok mindig láthatók, a rácsok kevesebb oszlopra rendeződnek, a nézegető információs panele pedig a képre úszik.

<p>
  <img src="kepek/11-mobil-menu.png" alt="Mobil nézet: behúzható menü" width="260">
  <img src="kepek/11-mobil-informacio.png" alt="Mobil nézet: információs panel" width="260">
</p>

Az akadálymentesség a felület egészén következetes elveket követ:

- **Billentyűzettel bejárható elemek:** minden fájl és mappa fókuszálható, látható fókuszkerettel.
- **Akadálymentes nevek:** a csak ikonból álló gombok felirattal és buborékszöveggel is rendelkeznek.
- **Visszajelzés:** a műveletek eredménye élő régióban jelenik meg, a töltőállapotok `role="status"` jelölést kapnak.
- **Szerepkörök:** a kapcsolók `role="switch"`, a nézetváltó gombok `aria-pressed` jelölést kapnak.

A böngészős tesztek a felületet szerepkörök és akadálymentes nevek alapján érik el (pl. `getByRole("menuitem", { name: "Törlés" })`), nem CSS-osztályok alapján. Egy teszt tehát csak akkor tud egy elemet megtalálni, ha az a segítő technológiák számára is helyesen van jelölve: a tesztcsomag egyben az akadálymentes jelölés ellenőrzése is.

## 11.9 Tesztelés

### Unit tesztek

A fejezet két új, tisztán logikai backend-modulját unit tesztek fedik le:

| Modul | Teszt | Fedett esetek |
|---|---|---|
| [file-type.ts](../app/backend/src/files/file-type.spec.ts) | 13 | MIME-alapú felismerés képnél/videónál/hangnál, kiterjesztés-alapú felismerés `application/octet-stream` esetén, ismeretlen kiterjesztés, a `Map`-alapú kiterjesztés-tábla a `constructor` nevű fájlra is helyesen válaszol |
| [media-metadata.ts](../app/backend/src/media/media-metadata.spec.ts) | 16 | EXIF-kiolvasás és a felcserélt szélesség/magasság elforgatott fotóknál, `ffprobe`-kimenet feldolgozása videónál és hangnál, a beágyazott albumborító kiszűrése, a tört képfrekvencia kerekítése, hibatűrés sérült/olvashatatlan fájlnál |

A két modul a hibátlanul lefutó backend unit-tesztkészlet része, a médiakönyvtár és a Drive-szerű funkciók moduljaival együtt (10.8 és 12.9 alfejezet); a végleges készlet 67 tesztből áll (16. fejezet).

### API-tesztek a két új végponton

A `GET /files/:id/details` és a `GET /folders/:id/details` jogosultság-ellenőrzését és válaszformátumát közvetlen `curl`-alapú teszt igazolta a futó rendszeren:

| Ellenőrzött viselkedés | Eredmény |
|---|---|
| A miniatűrök a háttérben elkészülnek | ✅ 1/1 |
| Kép adatlapja – típus és kiterjesztés, felbontás, EXIF (felvételi idő időzóna nélkül), útvonal a gyökértől; a háttérfolyamat nem módosította az `updatedAt`-et | ✅ 5/5 |
| Videó adatlapja – felbontás, kodekek, képfrekvencia, hangsávszám, hossz; nincs fényképezési adat; az `updatedAt` változatlan | ✅ 3/3 |
| Szövegfájl adatlapja – nincs technikai adat, útvonal | ✅ 1/1 |
| Mappa-adatlapok – rekurzív `fileCount`, `subfolderCount`, `totalSizeBytes`, a szülő útvonala | ✅ 2/2 |
| Jogosultság és hibautak – idegen fájl és mappa → `403`, hitelesítés nélkül → `401`, nem létező fájl → `404` | ✅ 4/4 |
| **Összesen** | **✅ 16/16** |

A szkript: [app/tests/api/11_fajlinformaciok_teszt.sh](../app/tests/api/11_fajlinformaciok_teszt.sh).

### Böngészős (Playwright) tesztek

A felület tesztje ([fajlkezeles.spec.ts](../app/frontend/e2e/fajlkezeles.spec.ts)) egy valódi felhasználó munkamenetét követi végig sorban: bejelentkezés, fájlböngészés, helyi menü tartalma és billentyűzetes kezelése, információs panel képnél és videónál, átnevezés, fájl- és mappatörlés, médianézegető (nagyítás, lapozás, bélyegképsáv, törlés), videólejátszó gyorsbillentyűi, galéria és sötét téma – 12 teszt. Ehhez társul egy külön, mobil nézetre szűkített teszt ([mobil.spec.ts](../app/frontend/e2e/mobil.spec.ts)): behúzható menü, érintéssel nyitható helyi menü, információs panel.

| Teszt | Eredmény |
|---|---|
| Bejelentkezés, navigáció | ✅ |
| Fájlböngésző (mappák/fájlok szakaszai) | ✅ |
| Helyi menü tartalma, billentyűzetes kezelés, nézetablakon belül marad | ✅ |
| Információs panel – kép EXIF-adatokkal | ✅ |
| Információs panel – videó technikai adatai | ✅ |
| Átnevezés F2-vel | ✅ |
| Fájl törlése – megerősítés, fókusz a „Mégse” gombon | ✅ |
| Mappa törlése – a megerősítő ablak összesíti a tartalmat | ✅ |
| Médianézegető – nagyítás, lapozás, bélyegképsáv, törlés | ✅ |
| Videólejátszó – gyorsbillentyűk | ✅ |
| Galéria – havi csoportosítás, helyi menü | ✅ |
| Sötét téma | ✅ |
| Mobil nézet – behúzható menü, érintéses helyi menü, információs panel | ✅ |
| **Összesen** | **✅ 13/13** |

A tesztek az éles (production) Docker-összeállítás ellen futnak (15. fejezet), és a felületet kizárólag szerepkörök és akadálymentes nevek alapján érik el – ez egyben az akadálymentes jelölés ellenőrzése is (11.8 alfejezet). A táblázatban szereplő eredmények a 12. fejezet Drive-szerű funkcióinak véglegesítése után, egyetlen, mind a 23 böngészős tesztet (11. és 12. fejezet együtt) lefuttató közös menetből származnak – ez a legszigorúbb próba, mert a két fejezet tesztjei ugyanazon a kódon, egymás után futnak.

## 11.10 Fejlesztés közben feltárt problémák

- **A betöltött, de nem használt betűtípus** (11.2 alfejezet). A projekt kezdete óta fennálló sablonhiba: a Geist betűtípus letöltődött, a felület mégis Ariallal jelent meg.
- **A „Módosítva” időpont** (11.3 alfejezet). A háttérfolyamatok a Prisma `@updatedAt` mezőjét is frissítették, így az időpont nem a felhasználói módosításokat jelezte.
- **Az EXIF-idő időzónája** (11.3 alfejezet). Az időzóna nélküli felvételi idő UTC-ként értelmezve órákkal eltolva jelent volna meg.
- **A helyi menü mérése animáció közben** (11.4 alfejezet). A böngészős teszt által feltárt hiba: a nézet szélén nyitott menü a transzformált méret mérése miatt kilógott.
- **A React Compiler lint-szabálya.** A frontend lint-konfigurációjának React Compiler szabálya kifogásolta, hogy az admin oldalon egy függvényt a deklarációja előtt hívott meg egy effekt. Ez a korábbi kódban is így volt, a szabály az oldal átírásakor jelezte. A javítás a függvényt `useCallback`-ként a hívás elé helyezi.
- **Két tesztkörnyezeti jelenség.** A Windows-os `curl` a parancssori argumentumokat a konzol kódlapján adja át, ezért az API-tesztben az ékezetes mappanév UTF-8 fájlból kerül elküldésre. A frontend konténer újraépítése pedig az nginxet is újraindítja; az ez alatt futó API-kérések üres választ kapnak, ezért a tesztek az újraépítés befejezése után futnak. Egyik sem az alkalmazás hibája, de mindkettő a konténerizációs környezet sajátossága, ezért a 15. fejezet is kitér rájuk.

## 11.11 Korlátozások

- **Nincs többes kijelölés.** A műveletek egyszerre egy elemre vonatkoznak; több fájl egyidejű törlése vagy letöltése továbbfejlesztési lehetőség. *(A 12. fejezetben megvalósul.)*
- **Nincs lomtár.** A törlés végleges; ezt a megerősítő ablak és a mappa-összesítés enyhíti, de nem helyettesíti. *(A 12. fejezetben megvalósul.)*
- **Nincs áthelyezés a felületen.** A backend támogatja a fájlok és mappák áthelyezését (8. fejezet), a helyi menüben azonban ez még nem érhető el. *(A 12. fejezetben megvalósul, kiegészülve a másolással is.)*
- **A technikai adatokat minden megnyitáskor újraolvassa a rendszer.** A mért válaszidő mellett ez nem érzékelhető, gyorsítótár nincs. HEIC-képeknél a felbontás csak libheif-támogatású `sharp` esetén olvasható ki.
- **A bélyegképsáv minden elemet kirajzol.** Több ezer fájlos mappánál virtualizált lista lenne indokolt.
- **A mozi-oldalak saját megjelenése megmaradt.** A filmek és sorozatok poszterein nincs helyi menü; ezek az oldalak a 10. fejezetben leírt adatlapot használják.
- **A böngészős tesztek nem törlik a létrehozott felhasználókat.** Az alkalmazásnak nincs felhasználótörlő végpontja; a tesztek a saját mappáikat törlik, a tesztfelhasználók (`e2e-ui-…` e-mail-címmel) az adatbázisban maradnak.

## 11.12 Következő lépés

A 12. fejezet a fenti korlátozások közül hármat – a többes kijelölést, a lomtárat és az áthelyezést – old fel, a másolással, a megosztás öröklődésével, a kereséssel, a rendezéssel és a mappaszínekkel kiegészítve: ezek együtt a hasonló megoldások (2. fejezet) áttekintésekor egy standard fájlkezelőtől elvárt alapfunkciók. A 13. fejezet a médialejátszást és a nagy fájlok feltöltését teszi általánosan megbízhatóvá, a 14. fejezet pedig a keresés felületi elhelyezését alakítja kontextuálissá. A 15. fejezet a teljes rendszer konténerizációját (Docker Compose, nginx reverse proxy) mutatja be összefüggően. A 16. fejezet a tesztelési stratégiát foglalja össze, amelyben az itt és a 12. fejezetben bevezetett böngészős tesztcsomag a unit tesztek és a mock-szerveres integrációs teszt mellé kerül harmadik szintként.
