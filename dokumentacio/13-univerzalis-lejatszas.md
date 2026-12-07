# 13. Univerzális lejátszás és nagy fájlok kezelése

## 13.1 Áttekintés és lefedett követelmények

A rendszer valódi, otthoni méretű tartalommal való használata két, egymástól független, de rokon gyakorlati korlátot mutatott meg:

- A médianézegető (11.6 alfejezet) a videót mindig az eredeti, feltöltött kódolásában adta át a böngészőnek – ha az nem tartalmazott a böngésző számára natívan értelmezhető kép- és hangkodeket (pl. egy régebbi kamera MPEG-4/DivX kódolású `.avi` fájlja, vagy egy telefon H.264/AAC tartalmú, de `.mov` tárolóba csomagolt felvétele), a lejátszás egyszerűen nem indult el, visszajelzés nélkül.
- A feltöltés (8. fejezet) 2 GB-on egy kemény korlátba ütközött – jóval egy valódi, több tíz gigabájtos film (különösen egy UHD Blu-ray remux) mérete alatt. A feltöltés ilyenkor mindig megszakadt, a felhasználó számára megmagyarázhatatlanul.

Ezekből született a 3. fejezetben rögzített FR-40–FR-41 követelménycsoport, amelynek megvalósítását ez a fejezet dokumentálja.

| Azon. | Követelmény | Megvalósítja |
|---|---|---|
| FR-40 | A böngésző számára natívan nem lejátszható videofájlok automatikus, igény szerinti átalakítása | `MediaService.getPlaybackStatus`/`preparePlayableVariant`, `VideoPlayer` |
| FR-41 | A feltöltés méretének és időtartamának otthoni, több tíz gigabájtos fájlokhoz igazítása | `nginx.conf`, `files.module.ts` (`MAX_UPLOAD_BYTES`) |

A két probléma megoldása jellegében is eltér: az első egy új, a médiakönyvtár szkenneléséhez (10.4 alfejezet) és a hangsáv-remuxhoz (9. fejezet kiegészítés) hasonló, `ffmpeg`-re épülő háttérfeldolgozás; a második egyetlen konfigurációs korlát felismerése és emelése, valódi feltöltéssel igazolva.

## 13.2 Univerzális lejátszás

### Két szint: átcsomagolás, és csak ha az nem elég, újrakódolás

A médianézegető nem alkalmaz egységesen teljes újrakódolást minden nem `video/mp4`/`video/webm` fájlra – az egy sokkal lassabb, CPU-igényesebb művelet lenne, mint amennyire a legtöbb esetben szükség van rá. Ehelyett a `MediaService` ([media.service.ts](../app/backend/src/media/media.service.ts)) `ffprobe`-bal megvizsgálja a fájl tényleges kép- és hangkodekjét, és eszerint dönt:

| Eset | Művelet | Költség |
|---|---|---|
| A kép- és hangkodek is böngészőkompatibilis (`h264`/`vp8`/`vp9`/`av1`, illetve `aac`/`mp3`/`opus`/`vorbis`), csak a tároló (pl. `.mov`, `.mkv`) nem ideális | Átcsomagolás (`-c copy`) – a tényleges kép/hangadatot nem kódolja újra, csak MP4 tárolóba helyezi | Nagyon gyors (a fájl méretétől szinte független) |
| A kép- vagy hangkodek is inkompatibilis (pl. egy régebbi MPEG-4/DivX/WMV kódolású fájl) | Teljes újrakódolás H.264/AAC-re (`libx264`, `veryfast` előbeállítás) | CPU-igényes, a fájl hosszával arányos |

Ez a kétszintű megközelítés a gyakorlatban jellemző esetet – egy telefonnal vagy kamerával rögzített, már H.264/AAC tartalmú, csak „rossz” tárolóba csomagolt felvételt – gyakorlatilag ingyen oldja meg, és a valóban drága újrakódolást csak akkor futtatja, amikor ez elkerülhetetlen.

### Lusta kiértékelés, lemezes gyorsítótár

Az átalakítás nem a feltöltéskor, hanem **az első lejátszási kísérletkor** indul el – egy feltöltött, de soha meg nem nyitott videó sosem kerül feldolgozásra, ami egy otthoni szerveren (NFR-1) értékes CPU-időt takarít meg. Az eredmény egy determinisztikus kulcs (`playableVideoKey`) alatt, a hangsáv-variánsokéhoz ([audioVariantKey](../app/backend/src/media/media.service.ts)) hasonló módon kerül a lemezes gyorsítótárba (`variants/{fileId}-playable.mp4`) – a második és minden további lejátszás már ezt szolgálja ki, újbóli feldolgozás nélkül.

A folyamatban lévő és a véglegesen sikertelen előkészítéseket a szolgáltatás két, memóriabeli `Set`-ben tartja számon (`playbackJobs`, `playbackFailures`) – nincs hozzá dedikált adatbázis-oszlop, ugyanaz a döntés, mint a hangsáv-variánsoknál: a döntés kizárólag a lemezen lévő állapotból (létezik-e már a variáns) és ebből a két halmazból származik.

```
GET /media/:fileId/tracks
  mimeType natívan lejátszható (mp4/webm)? -> "ready"
  létezik már a kész variáns a lemezen?    -> "ready"
  korábban véglegesen sikertelen volt?      -> "unsupported"
  fut már rá előkészítés?                   -> "processing" (várakozás)
  egyébként: elindítja a háttér-előkészítést, és "processing"-et ad vissza
```

### Egy meglévő végpont bővítése, nem egy új

A státusz lekérdezéséhez nem készült önálló végpont: a `GET /media/:fileId/tracks` – amelyet a lejátszó ([VideoPlayer.tsx](../app/frontend/src/components/VideoPlayer.tsx)) amúgy is meghív a hangsávok és feliratok lekérdezéséhez – egyetlen új `playback` mezővel bővült (`"ready" | "processing" | "unsupported"`). Amíg ez `"processing"`, a lejátszó ugyanezt a végpontot kérdezi le ismételten, 2 másodpercenként, amíg az állapot meg nem változik – nincs szükség pollozásra dedikált, külön végponton.

### A streamelés a kész variánst szolgálja ki

A meglévő `resolveStreamSource` ([media.service.ts](../app/backend/src/media/media.service.ts)) – amely eddig is döntött arról, hogy az eredeti fájlt vagy egy adott hangsávra remux-olt variánst kell-e kiszolgálni – kiegészült: az alapforrás mostantól a kész lejátszási variáns, ha az létezik, egyébként (visszafelé kompatibilis módon) az eredeti fájl. A hangsáv-remux logika, ha egy nem alapértelmezett hangsávot kér a kliens, erre az alapforrásra épül, nem közvetlenül az eredeti fájlra – enélkül egy olyan videónál, amelynek teljes újrakódolásra volt szüksége, a hangsáv-váltás visszahozná az eredeti, lejátszhatatlan képkodeket.

### A lejátszó három új állapota

![Átalakítás közben](kepek/13-univerzalis-lejatszas-atalakitas.png)

A `VideoPlayer` a `playback` mező alapján három, a megszokott lejátszó-felület elé kerülő állapotot különböztet meg:

- **Betöltés** – még nem érkezett válasz a `/tracks` végpontról (jellemzően csak egy pillanatig tart).
- **Átalakítás lejátszáshoz…** – a szerver éppen előkészíti a fájlt; forgó jelzéssel, `role="status"` jelöléssel (akadálymentesség).
- **„Ez a fájl nem játszható le a böngészőben.”** – a végleges hiba állapota, figyelmeztető ikonnal és egy „Fájl letöltése” gombbal, hogy a felhasználó legalább le tudja tölteni és egy asztali lejátszóval megnézni.

![Sikertelen átalakítás: hibaüzenet és letöltési lehetőség](kepek/13-univerzalis-lejatszas-hiba.png)

A `<video>` elem `onError` eseményét is figyeli a lejátszó: egy, a státusz-ellenőrzés után is bekövetkező, valódi lejátszási hiba (pl. egy a hálózat közben megszakadt kapcsolat) ugyanezt a hibaállapotot mutatja, nem egy csendben megakadt, néma feketeséget.

## 13.3 Nagy fájlok feltöltése

### A talált korlát

A feltöltés Multer-konfigurációja ([files.module.ts](../app/backend/src/files/files.module.ts)) és az nginx reverse proxy ([nginx.conf](../app/nginx/nginx.conf)) egyaránt 2048 MiB-ban maximálta a feltölthető fájl méretét – a két korlát tudatosan összehangolt volt (a kód megjegyzése is erre utalt), csak túl alacsonyan. Egy 10 GB-os film feltöltése ezen mindig elbukott, a felhasználó számára megmagyarázhatatlan, félbeszakadó feltöltésként.

### A javítás: nagyobb korlát, hosszabb időtúllépés

| Beállítás | Régi érték | Új érték | Hely |
|---|---|---|---|
| `client_max_body_size` | 2048M | 200000M (≈ 195 GiB) | [nginx.conf](../app/nginx/nginx.conf) |
| `MAX_UPLOAD_BYTES` (Multer) | 2048 MiB | 200 000 MiB | [files.module.ts](../app/backend/src/files/files.module.ts) |
| `client_body_timeout` / `proxy_read_timeout` / `proxy_send_timeout` | 60 s (nginx alapértelmezés) | 3600 s | [nginx.conf](../app/nginx/nginx.conf) |

A méretkorlát emelése önmagában nem lett volna elég: egy sok gigabájtos fájl feltöltése otthoni internetkapcsolaton – ahol a feltöltési sávszélesség jellemzően jóval a letöltési alatt marad – akár órákig is tarthat. Az nginx alapértelmezett, 60 másodperces időtúllépése (az egymást követő olvasások, illetve írások közötti, nem a teljes kérés hosszára vonatkozó határidő) egy percnél hosszabb átmeneti akadásnál menet közben megszakította volna a feltöltést. Az új, 1 órás határidő ugyanakkor ártalmatlan a normál, gyors kérésekre nézve – csak a ténylegesen elhúzódó adatátvitelnél számít.

A kb. 195 GiB-os (pontosan 200 000 MiB-os) felső korlát tudatos választás: nagyvonalú (egy UHD Blu-ray remux is bőven elfér alatta), de nem szó szerint korlátlan – egy véletlen vagy hibás kérés nem tudja korlátlanul megtölteni a lemezt.

### Ellenőrzés valódi feltöltéssel

A javítást egy 2200 MiB-os (a régi, 2048 MiB-os korlátnál nagyobb, de a teszteléshez még kezelhető méretű) fájl valódi feltöltésével igazoltam a futó rendszeren: a kérés `201 Created` választ adott, a válasz `sizeBytes` mezője pontosan `2306867200`-at (2200 MiB, kb. 2,3 GB) mutatott, a régi korlát mellett a rendszer ezt a kérést biztosan elutasította volna.

## 13.4 Tesztelés

### API-teszt a futó rendszeren

Egy `curl`-alapú integrációs teszt igazolja mindkét lejátszási utat és a hibakezelést, a valódi Docker-összeállítás ellen:

| Ellenőrzött viselkedés | Eredmény |
|---|---|
| Natívan lejátszható `.mp4` → azonnal `ready`, feldolgozás nélkül | ✅ |
| `.mov` (H.264/AAC, „rossz” tároló) → feldolgozás után `ready`, a kiszolgált videó H.264 | ✅ |
| `.avi` (MPEG-4/MP3, valóban inkompatibilis kodek) → feldolgozás után `ready`, a kiszolgált videó H.264 | ✅ |
| Sérült/olvashatatlan fájl → `unsupported` | ✅ |
| Range-request (206 Partial Content) tekerés az újrakódolt kimeneten is működik | ✅ |
| **Összesen** | **✅ 7/7** |

### Böngészős (Playwright) tesztek

![Sikeres átalakítás után a videó lejátszható](kepek/13-univerzalis-lejatszas-kesz.png)

A funkció tesztje ([univerzalis-lejatszas.spec.ts](../app/frontend/e2e/univerzalis-lejatszas.spec.ts)) egy kifejezetten nagyobb felbontású/hosszabb (1920×1080, 12 másodperces) MPEG-4/MP3 kódolású tesztfájlt tölt fel – ez a teljes újrakódolást néhány másodpercig ténylegesen elhúzza, így a „Átalakítás lejátszáshoz…” állapot megbízhatóan elkapható a tesztben, nem csak egy villanásnyi átmenet.

| Teszt | Eredmény |
|---|---|
| Inkompatibilis kodekű videó – átalakítás után lejátszhatóvá válik | ✅ |
| Olvashatatlan fájl – hibaüzenet és letöltési lehetőség jelenik meg | ✅ |
| **Összesen** | **✅ 2/2** |

A két új teszt a korábbi fejezetek 24 böngészős tesztjével együtt, egyetlen közös, mind a 26 tesztet lefuttató menetben is hibátlanul lefut.

## 13.5 Fejlesztés közben feltárt problémák

- **A lejátszó „ready” alapértelmezése valódi hibát okozott.** Az első változat a `tracks` állapotot `{ playback: "ready" }` értékkel indította – abból a megfontolásból, hogy a fájlok túlnyomó többségénél (natívan lejátszható MP4/WebM) ez azonnal helyes, és így a lejátszás egy fölösleges hálózati kör nélkül indulhat. A gyakorlatban ez egy valódi hibát okozott: egy átalakításra szoruló fájlnál a `<video>` elem az ELSŐ renderelésnél, a valódi állapot ismerete előtt nekilátott a streamelésnek – ilyenkor a szerver (visszafelé kompatibilis módon) még az eredeti, feldolgozatlan fájlt szolgálta ki, amelyet a böngésző demuxere `DEMUXER_ERROR_COULD_NOT_OPEN` hibával elutasított. A lejátszó ekkor a hibaállapotra váltott, és – mivel a `videoError` jelzőt semmi nem állította vissza – **véglegesen ott is maradt**, annak ellenére, hogy a háttérben az átalakítás időközben sikeresen befejeződött. A hibát böngésző hálózati- és konzolnaplózással sikerült visszavezetni: a hibás kérés URL-je és a `PipelineStatus::DEMUXER_ERROR_COULD_NOT_OPEN` üzenet egyértelműen az idő előtti, eredeti fájlra mutató kérésre utalt. A javítás a `tracks` kezdőértékét `null`-ra ([„még nem tudjuk”] állapotra) cserélte, és a lejátszó a `<video>` elemet csak az első valódi válasz megérkezése után rendereli – a közönséges esetben ez a késleltetés a gyakorlatban észrevehetetlen, cserébe a hibás út teljesen megszűnt.
- **WSL2-hálózati leállás egy hosszú, sok konténer-újraépítést tartalmazó fejlesztői munkamenet után.** A fejlesztés (és különösen a böngészős tesztek ismételt futtatása) sok, egymást követő `docker compose up -d --build` és `docker compose restart nginx` hívást igényelt. Egy különösen hosszú munkamenet után a `localhost:8080` port elérhetetlenné vált – a Windows `wslrelay.exe` folyamata tucatnyi, soha le nem záruló (`CloseWait` állapotú) kapcsolatot halmozott fel. A `docker compose restart nginx`, sőt a teljes `docker compose down && up` sem oldotta meg, mert a hiba nem a konténerekben, hanem a Windows/WSL2 hálózati rétegben volt. A `wsl --shutdown` (a WSL2 alrendszer újraindítása, a konténerek megtartásával) átmenetileg helyreállította a kapcsolatot; egy még hosszabb munkamenet végén azonban a Docker Desktop maga is elvesztette a kapcsolatot a WSL2 motorral („unexpected error… context deadline exceeded”), amit csak a gép újraindítása oldott meg. Az alkalmazás kódját, illetve a Docker-kötetekben (Postgres-adatbázis, feltöltött médiaállományok) tárolt adatokat egyik esemény sem érintette – mindkettő a fejlesztői környezet (Windows + WSL2 + Docker Desktop), nem az alkalmazás sajátossága, hasonlóan a korábban dokumentált nginx állott upstream-kapcsolathoz és Windows porttartomány-foglaláshoz (11.10, 12.10 alfejezet).

## 13.6 Korlátozások

- **Nincs adaptív bitráta.** Az átalakítás egyetlen, fix minőségi profilt (H.264, `crf 23`) állít elő – nincs több felbontású/bitrátájú változat a kliens sávszélességéhez igazítva, ellentétben egy teljes Plex-szerű streamelési megoldással.
- **Az átalakítás állapota csak memóriában él.** A `playbackJobs`/`playbackFailures` halmazok a backend újraindításakor elvesznek – egy félbeszakadt előkészítés egyszerűen újraindul a következő lejátszási kísérletkor, egy korábban sikertelen pedig újra megpróbálódik. Egygépes, otthoni telepítésnél (NFR-1) ez elfogadható.
- **Nincs átalakítási folyamatjelző.** A felhasználó csak azt látja, hogy folyamatban van az átalakítás, a várható hátralévő időt nem – egy hosszú, több gigabájtos fájl teljes újrakódolása így türelmet igényel, visszajelzés nélkül arra, meddig tarthat.
- **A feltöltésnek nincs folytatható (resumable) módja.** Egy sok gigabájtos feltöltés megszakadása esetén (pl. hálózati kapcsolat elvesztése) a feltöltést elölről kell kezdeni; nincs olyan mechanizmus, amely a már átküldött részt megőrizné.
- **A kb. 200 GB-os (200 000 MB-os) korlát még mindig egy kemény felső határ,** nem szó szerint korlátlan méret – ez tudatos, a lemez véletlen teljes megtelése elleni védelem.

## 13.7 Következő lépés

A 14. fejezet a keresés felületi elhelyezését alakítja át kontextuális, oldalankénti szűrőkké. A 15. fejezet a teljes rendszer konténerizációját (Docker Compose, nginx reverse proxy) mutatja be összefüggően. A 16. fejezet a tesztelési stratégiát foglalja össze, amelyben a 10–14. fejezetben bevezetett három szint – unit tesztek, mock-szerveres/API-integrációs tesztek, böngészős tesztek – egységes képet ad a rendszer minőségbiztosításáról.
