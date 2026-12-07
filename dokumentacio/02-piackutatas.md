# 2. Piackutatás és hasonló megoldások elemzése

> **Megjegyzés a hallgatónak:** ez a fejezet a szerzők saját ismeretei és a projektek publikus dokumentációja alapján készült áttekintés. A végleges leadás előtt érdemes az egyes projektek hivatalos dokumentációját (verziószámok, aktuális funkciólista) még egyszer ellenőrizni és a felhasznált forrásokat pontosan hivatkozni (irodalomjegyzék, 17. fejezet melléklete).

## 2.1 A vizsgálat célja

Mielőtt egy rendszer architektúráját megterveznénk, célszerű megvizsgálni a piacon már létező, hasonló célú megoldásokat: milyen problémát oldanak meg, milyen technológiai döntéseket hoztak, és – ami a jelen dolgozat szempontjából a legfontosabb – hol vannak azok a rések, amelyeket a saját megoldás célzottan tölthet be. A vizsgálat három, egymástól eltérő fókuszú, de a témához szorosan kapcsolódó rendszerre terjed ki: **Plex**, **Nextcloud** és **Immich**.

## 2.2 Plex

A Plex elsődlegesen **médiafogyasztásra** (film, sorozat, zene, fotó) optimalizált médiaszerver. A felhasználó saját gyűjteményét (pl. digitalizált filmek) tölti fel a szerverre, amely automatikusan metaadatokat (borító, leírás, szereposztás) gyűjt külső adatbázisokból (pl. TheMovieDB), és a tartalmat a Plex saját, letisztult kliensalkalmazásain (TV, mobil, web) keresztül teszi elérhetővé, beépített, minőségalkalmazkodó transzkódolással.

**Erősségek:**
- Kiforrott, letisztult felhasználói élmény médiafogyasztásra, gazdag kliens-ökoszisztéma (okostévé, mobil, set-top box).
- Automatikus metaadat-gazdagítás és erőforrás-hatékony, valós idejű transzkódolás különböző kliens-eszközökhöz.

**Korlátok a jelen projekt szempontjából:**
- A távoli hozzáférés a Plex saját (`plex.tv`) fiókrendszerén és relészerverén keresztül valósul meg – bár a média maga helyben marad, a hozzáférés-vezérlés és a kapcsolat felépítése egy külső, harmadik féltől üzemeltetett szolgáltatáson múlik. Ez ellentmond a dolgozat egyik alapvető céljának: a harmadik féltől való teljes függetlenségnek.
- A rendszer kifejezetten szórakoztató-médiára (film, zene) van optimalizálva, általános célú fájlkezelésre (dokumentumok, tetszőleges fájltípusok rendszerezése) nem alkalmas.
- Zárt forráskódú szerverkomponens, a jogosultságkezelés és a mélyebb testreszabás korlátozott.

A Plex nyílt forráskódú, külső fiók nélkül üzemeltethető alternatívája a **Jellyfin**. Hasonló könyvtármodellt követ: egy kijelölt mappa tartalmát külső adatbázisokból származó metaadatokkal egészíti ki. A Jellyfin azonban szintén a szórakoztató médiára összpontosít, általános fájlkezelést nem nyújt. A 10. fejezet médiakönyvtára ezt a Plexnél és a Jellyfinnél bevált könyvtár- és metaadat-mintát követi.

## 2.3 Nextcloud

A Nextcloud egy nyílt forráskódú, önállóan üzemeltethető **általános célú fájlszinkronizáló és -megosztó platform** (az ownCloud továbbfejlesztett elágazása), amely funkcionalitásában a Dropbox/Google Drive önhostolt megfelelőjének tekinthető, kiegészülve egy bővítményrendszerrel (naptár, kontaktok, csevegés, irodai dokumentumszerkesztés, galéria-jellegű média-nézegetők).

**Erősségek:**
- Kiforrott, finomszemcsés felhasználó- és jogosultságkezelés (csoportok, megosztási linkek, lejárati idő, jelszóval védett megosztás).
- Teljes mértékben önhostolható, nincs kötelező külső fiókfüggőség.
- Széles, aktív bővítmény-ökoszisztéma.

**Korlátok a jelen projekt szempontjából:**
- A PHP-alapú, moduláris „app”-architektúra rugalmas, de emiatt a rendszer alapból nem médiaközpontú: a videó streamelés, transzkódolás és a médiaspecifikus böngészési élmény (pl. idővonal-nézet fotókhoz) csak kiegészítő alkalmazásokkal (pl. *Memories* app) érhető el, nem a rendszer natív, elsődleges funkciója.
- A nagy, általános célú „app-platform” jelleg miatt a rendszer architektúrája (PHP, sok modul, komplex konfiguráció) nehezebben áttekinthető és nehezebben reprodukálható egy szakdolgozat kereteiben, mint egy célzottan, karcsúbb rétegekre tervezett rendszer.

## 2.4 Immich

Az Immich egy fiatal, aktívan fejlesztett, nyílt forráskódú **fotó- és videó-biztonsági mentési megoldás**, amelynek célja a Google Photos élmény önhostolt kiváltása: automatikus mobil háttérmentés, idővonal-nézet, albumok, arc- és objektumfelismerés gépi tanulás segítségével, megosztási linkek.

**Erősségek – és relevancia a jelen projekt technológiai döntéseihez:**
- Architektúrája jól dokumentált, moduláris: **NestJS** (Node.js/TypeScript) backend, **PostgreSQL** adatbázis (kiterjesztve `pgvector`-ral a gépi tanulási embeddingekhez), **Redis** háttérfeladat-sorhoz, különálló Python-alapú gépi tanulási mikroszolgáltatás, natív (Flutter) mobilalkalmazás az automatikus mentéshez.
- A rendszer kifejezetten Docker Compose-ra tervezett, konténerenkénti szolgáltatás-bontással – ez a jelen dolgozat konténerizációs megközelítésének is közvetlen mintája és igazolása.
- Teljesen önhostolt, nincs kötelező külső fiók vagy relészerver.

**Korlátok a jelen projekt szempontjából:**
- Kizárólag fotó- és videótartalomra fókuszál; általános fájlkezelés (tetszőleges dokumentumok, mappastruktúrák, megosztás) nem célja a rendszernek.
- A gépi tanulási funkciók (arcfelismerés) jelentős erőforrásigénye és a Python-alapú mikroszolgáltatás bevezetése olyan komplexitást ad a rendszerhez, amely egy BSc szakdolgozat kereteiben nem elsődleges cél.

## 2.5 Összehasonlító táblázat

| Szempont | Plex | Nextcloud | Immich | Jelen projekt |
|---|---|---|---|---|
| Fókusz | Szórakoztató média (film, zene) | Általános fájlszinkron és -megosztás | Fotó/videó biztonsági mentés | Általános fájlkezelés **és** médiafogyasztás egységesen |
| Backend technológia | Zárt forráskódú (natív + Node.js elemek) | PHP | NestJS (Node.js/TS) | NestJS (Node.js/TS) |
| Adatbázis | SQLite | MySQL/PostgreSQL/SQLite | PostgreSQL (+ pgvector) | PostgreSQL (Prisma ORM) |
| Teljesen önhostolt (nincs kötelező külső fiók) | ✗ (plex.tv fiók/relé szükséges) | ✓ | ✓ | ✓ |
| Natív videó streaming/transzkódolás | ✓ (kiforrott) | Részleges (kiegészítő app) | ✓ (fotó/videó fókusszal) | ✓ (alap szintű, tervezett) |
| Finomszemcsés jogosultságkezelés | Korlátozott | ✓ (kiforrott) | Alapszintű (albumszintű) | ✓ (mappa-/fájlszintű, tervezett) |
| Konténerizált terjesztés | Részleges | ✓ | ✓ | ✓ (Docker Compose) |
| Nyílt forráskód | ✗ (szerver zárt) | ✓ | ✓ | ✓ (saját fejlesztés) |

## 2.6 A saját megoldás elhelyezése

A vizsgált három rendszer jól mutatja, hogy a piacon **vagy** a médiafogyasztásra (Plex), **vagy** az általános fájlkezelésre (Nextcloud), **vagy** kifejezetten a fotó-/videó-archiválásra (Immich) optimalizált, egymástól elkülönülő megoldások érhetők el – olyan rendszer, amely mindkét felhasználói igényt (általános fájlkezelés **és** média-streaming) egységes adatmodellben, teljesen önhostolt módon, kompakt, jól dokumentálható architektúrával fedi le, nem jellemző.

A jelen dolgozatban fejlesztett alkalmazás technológiai stackjének megválasztásakor emiatt tudatosan az **Immich által igazolt, modern TypeScript-alapú, konténerizált architektúra-mintát** vesszük alapul (NestJS backend, PostgreSQL adatbázis, Docker Compose), a hatókört azonban az Immich fotóközpontú megközelítésénél tágabban, a Nextcloud általános fájlkezelési szemléletéhez közelítve határozzuk meg – miközben a Nextcloud plugin-alapú komplexitása helyett egy célzottan karcsú, jól áttekinthető, néhány jól definiált rétegre bontott architektúrát valósítunk meg. A Plexhez hasonló, kötelező külső fiók-/relészerver-függőséget a rendszer tudatosan elkerüli: a 4. fejezetben bemutatott architektúra kizárólag a felhasználó saját infrastruktúráján fut.
