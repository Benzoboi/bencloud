# 17. Összegzés és továbbfejlesztési lehetőségek

## 17.1 A dolgozat célja és az elért eredmény

A dolgozat egy otthoni média- és fájlszerver alkalmazás (BenzoLak) tervezését és megvalósítását tűzte ki célul: egy saját infrastruktúrán futó, több felhasználó által is használható rendszert, amely a fájlok tárolása és rendszerezése mellett a fényképek és videók böngészőn belüli, letöltés nélküli megtekintését és lejátszását, a filmek/sorozatok moziszerű böngészését, valamint a tartalom más felhasználókkal való biztonságos megosztását is biztosítja.

A megvalósult rendszer egy NestJS/Prisma/PostgreSQL backendből, egy Next.js frontendből és egy nginx reverse proxyból áll, teljes egészében Docker Compose-szal konténerizálva (15. fejezet). A 3. fejezetben rögzített 43 funkcionális követelményből **42 teljes egészében megvalósult** – az egyetlen el nem készült elem (FR-6, nyilvános megosztási link) egy tudatosan, a hatókör reálisan tartása érdekében későbbre halasztott „Should” prioritású elem, nem egy elmaradt „Must” követelmény.

## 17.2 A követelmények teljesülése

### Felhasználókezelés és jogosultságok (FR-1–FR-7, 7. fejezet)

| Azon. | Rövid leírás | Állapot |
|---|---|---|
| FR-1 | Regisztráció, bejelentkezés | ✅ Kész |
| FR-2 | Jelszó hash-elt tárolása | ✅ Kész |
| FR-3 | JWT munkamenet (access + refresh) | ✅ Kész |
| FR-4 | Admin/user szerepkör | ✅ Kész |
| FR-5 | Mappa-/fájlmegosztás | ✅ Kész – kiegészítve az öröklődő jogosultsággal (12. fejezet) |
| FR-6 | Nyilvános megosztási link | ❌ Elmaradt – lásd 17.4 |
| FR-7 | Admin felhasználókezelés | ✅ Kész |

### Fájl- és médiakezelés (FR-8–FR-16, 8–9. fejezet)

| Azon. | Rövid leírás | Állapot |
|---|---|---|
| FR-8 | Feltöltés, mappastruktúra | ✅ Kész – nagy fájlokra kiterjesztve (13. fejezet) |
| FR-9 | Mappaműveletek (létrehozás, átnevezés, áthelyezés, törlés) | ✅ Kész – teljes felülettel a 12. fejezetben |
| FR-10 | Letöltés | ✅ Kész |
| FR-11 / FR-12 | Kép-/videó-miniatűr | ✅ Kész |
| FR-13 | HTTP range-request streamelés | ✅ Kész – univerzális lejátszássá bővítve (13. fejezet) |
| FR-14 | Galérianézet | ✅ Kész – dátumtartomány-szűréssel kiegészítve (14. fejezet) |
| FR-15 | Fájlnév-alapú keresés | ✅ Kész (12. fejezet) – felülete a 14. fejezetben alakult át |
| FR-16 | EXIF-metaadatok | ✅ Kész (11. fejezet) – szűrési szempontként is felhasználva (14. fejezet) |

### Frontend / felhasználói felület (FR-17–FR-20, 9. fejezet) és médiakönyvtár (FR-21–FR-26, 10. fejezet)

Mind a tíz követelmény ✅ **kész** – a reszponzív, sötét/világos témát támogató fájlböngésző, valamint a filmek/sorozatok külső metaadattal kiegészített, moziszerű böngészése egyaránt megvalósult. Az FR-21 (könyvtárkénti kijelölés) a 10.10 alfejezetben a megosztott mappákra is kiterjedt.

### Felület és fájlműveletek (FR-27–FR-32, 11. fejezet) és Drive-szerű fájlkezelés (FR-33–FR-39, 12. fejezet)

Mind a tizenhárom követelmény ✅ **kész** – helyi menü, fájlinformációk, nagyítható/mozgatható médianézegető, valamint a megosztás öröklődése, lomtár, keresés, rendezés, áthelyezés, másolás, többes kijelölés és mappaszín.

### Univerzális lejátszás és nagy fájlok kezelése (FR-40–FR-41, 13. fejezet)

Mindkét követelmény ✅ **kész** – a böngésző számára natívan nem lejátszható videók automatikus, igény szerinti átalakítása, valamint a több tíz gigabájtos fájlok megbízható feltöltése.

### Kontextuális keresés (FR-42–FR-43, 14. fejezet)

Mindkét követelmény ✅ **kész** – a Galéria felvételi dátumtartomány szerinti, a Filmek/Sorozatok cím- és műfaj szerinti szűkítése, mindkettő a saját oldal fejlécébe építve, a korábbi, önálló keresőoldal helyett.

### Nem-funkcionális követelmények

| Azon. | Rövid leírás | Állapot | Fejezet |
|---|---|---|---|
| NFR-1 | Docker Compose-alapú telepíthetőség | ✅ Kész | 15. |
| NFR-2 | Nincs kötelező külső függőség | ✅ Kész | 10. |
| NFR-3 | Minden végpont hitelesít és jogosultságot ellenőriz | ✅ Kész | 7., 12. |
| NFR-4 | Path traversal elleni védelem | ✅ Kész | 8. |
| NFR-5 | Range-request alapú streamelés | ✅ Kész | 8., 13. |
| NFR-6 | Lapozott listázás nagy mappáknál | ✅ Kész | 8. |
| NFR-7 | Rétegzett, moduláris backend, cserélhető tárolási backend | ✅ Kész | 4., 8. |
| NFR-8 | Kulcsfontosságú logika automatizált tesztlefedettsége | ✅ Kész | 16. |
| NFR-9 | Magyar nyelvű, védésre alkalmas dokumentáció | ✅ Kész | – (a teljes dokumentáció) |

## 17.3 A fejlesztési módszertan: iteratív, valós használatból származó követelmény-feltárás

A dolgozat elkészülésének egyik tanulsága maga a folyamat: a 10–14. fejezetben bemutatott funkciócsoportok egyike sem szerepelt az eredeti követelménylistában (a 3. fejezet már a végleges, kibővített listát mutatja). Mindegyik ugyanabból a mintából született – **kitalálás → tervezés → megvalósítás → dokumentálás**, ebben a sorrendben –, miután a rendszer korábbi, már kész részének tényleges használata (nem elméleti tervezés) mutatott meg egy hiányosságot:

- A médiakönyvtár (10. fejezet) onnan indult, hogy a Filmek oldal a 9. fejezet után is csak egy sima fájllista maradt.
- A modern felület (11. fejezet) onnan, hogy a napi használat során a fájlműveletek nehezen felfedezhetőnek bizonyultak.
- A Drive-szerű funkciók (12. fejezet) onnan, hogy a hasonló megoldások (2. fejezet) ismételt áttekintése rámutatott, mennyi alapfunkció hiányzik egy modern fájlkezelőhöz képest.
- Az univerzális lejátszás és a nagy fájlok kezelése (13. fejezet) onnan, hogy a rendszert valódi, otthoni méretű tartalommal (több gigabájtos, nem mindig szabványos kódolású filmek) próbáltuk ki.
- A kontextuális keresés (14. fejezet) onnan, hogy a 12. fejezetben elkészült, önálló keresőoldal a napi használatban idegennek hatott a többi oldal saját, tartalomtípusra szabott böngészési élményéhez képest.

Ez a minta a 3. fejezet követelménylistáját is formálta: minden ilyen felismerés új, utólag felvett FR-csoportot eredményezett (FR-21–FR-26, FR-27–FR-32, FR-33–FR-39, FR-40–FR-41, FR-42–FR-43), a csoport bevezető szövege pedig mindig rögzítette, *miből* fakadt a felismerés – ez a döntések utólagos nyomon követhetőségét (NFR-9) is szolgálja. Egy előre, egyetlen lépésben megtervezett követelménylista valószínűleg nem tartalmazta volna ezeket – csak a rendszer tényleges, ismétlődő használata hozta felszínre őket, ami a szoftverfejlesztés egy általánosan elfogadott tapasztalatát (a korai és gyakori visszacsatolás értékét) igazolja vissza egy konkrét projekten.

## 17.4 Korlátozások összegzése és továbbfejlesztési lehetőségek

A korábbi fejezetek „Korlátozások” alfejezetei számos, tudatosan a szakdolgozat keretein kívül hagyott vagy egyszerűsített pontot rögzítettek. Ezek nagy része valódi, jól körülhatárolt továbbfejlesztési lehetőség:

### Rövid távon, a meglévő architektúrára épülve megvalósítható

- **Nyilvános, jelszóval/lejárati idővel védett megosztási link (FR-6).** A megosztási infrastruktúra (`Permission` tábla, `PermissionsService`) és a link adatmodellje (`ShareLink` tábla) már megvan; egy token-alapú, hitelesítés nélküli elérési útvonal és egy önálló biztonsági megfontolás (a nagyobb támadási felület miatt) szükséges hozzá.
- **A lomtár automatikus ürítése** (12. fejezet) – egy időzített háttérfolyamat, amely a 30 napnál régebbi elemeket véglegesen törli.
- **Folytatható (resumable) feltöltés** (13. fejezet) – egy megszakadt, több gigabájtos feltöltés jelenleg elölről kezdődik; egy darabokra bontott (chunked) feltöltési protokoll ezt kiküszöbölné.
- **A keresés kiterjesztése a megosztott mappák teljes tartalmára** (12., 14. fejezet), valamint **a mappaszín öröklődése** az almappákra.
- **Visszamenőleges EXIF-kiolvasás** a funkció bevezetése előtt feltöltött fényképekhez (14. fejezet) – egy, a médiakönyvtár szkenneléséhez hasonló, egyszeri háttérjob.
- **Folyamatos integráció (CI/CD)** (16. fejezet) – a jelenleg manuálisan futtatott három tesztelési szint automatizálása minden commitra.
- **Két biztonsági javítás** (7.3, 9.3) – a refresh token `HttpOnly` sütiben való tárolása a `localStorage` helyett, valamint a visszavont refresh tokenek újrafelhasználásának észlelése (ilyenkor a felhasználó összes aktív refresh tokenjének visszavonása, az RFC 9700 ajánlása szerint).

### Nagyobb architekturális kiterjesztést igénylő irányok

- **Adaptív bitrátájú videó-streaming** (több minőségi szint, a kliens sávszélességéhez igazodva, pl. HLS-csomagolással) – a 13. fejezet egyetlen, fix minőségi profilra szorítkozó, gyorsítótárazott átalakítása ennek egyszerűsített, de a gyakorlati problémát (a lejátszhatóság hiánya) már önmagában megoldó előfutára.
- **Natív mobilalkalmazás**, amely a reszponzív webes felület helyett/mellett natív élményt ad – ezen belül különösen egy **automatikus fényképszinkronizáló kísérő alkalmazás** (a telefon kamera-albuma és a szerver közötti, pl. csak Wi-Fi-n futó automatikus feltöltés) egy, a fejlesztés során felmerült, még ki nem dolgozott ötlet.
- **Gépi tanulás alapú funkciók** (arc-/objektumfelismerés, automatikus címkézés) – a követelményspecifikáció (3.5 alfejezet) által kezdettől fogva tudatosan kizárt terület.
- **Többszerveres, horizontálisan skálázott üzemeltetés** – a jelenlegi, egygépes otthoni méretskálázás (NFR-1) tudatos ellentéte; csak jelentősen nagyobb felhasználói kör esetén válna indokolttá.
- **Mentési (backup) stratégia** a Docker-kötetekhez, és **TLS/HTTPS-lezárás** az nginx szintjén (15. fejezet) – egy ténylegesen internetre is kitett (nem csak otthoni hálózaton belüli) üzemeltetéshez mindkettő gyakorlatilag elengedhetetlen lenne.

## 17.5 Zárszó

A dolgozat egy, a saját eredeti céljához (a 2. fejezetben vizsgált megoldások – Plex, Jellyfin, Nextcloud, Immich – legfontosabb, otthoni használatra releváns tulajdonságainak egy tudatosan lehatárolt, önállóan megépített alrendszerben való egyesítése) mérten teljes rendszert eredményezett: a felhasználó feltölthet, rendszerezhet, megoszthat, lejátszhat és böngészhet – méghozzá nem csak elméletben, hanem egy, a fejlesztés végén valódi, otthoni méretű tartalommal (több gigabájtos filmek, változatos formátumok) is kipróbált, és az így feltárt hiányosságok mentén tovább is csiszolt rendszerben.
