# 4. Architektúra tervezése

## 4.1 Architekturális alapelvek

A rendszer tervezésekor az alábbi alapelveket követjük, amelyek közvetlenül levezethetők a 3. fejezetben rögzített nem-funkcionális követelményekből:

- **Rétegzett elkülönítés** (NFR-7): a backend kontroller / szolgáltatás (service) / adatelérési réteg szerint tagolt, hogy az üzleti logika ne keveredjen a HTTP-specifikus vagy az adatbázis-specifikus kóddal.
- **Absztrakció a változékony részletek felett**: a fájltárolás konkrét megvalósítása (jelenleg: helyi lemez) egyetlen szolgáltatás, a `StorageService` mögé kerül, amely a tárolás részleteit elrejti a többi modul elől; így egy későbbi tárolócsere (pl. S3-kompatibilis objektumtárolóra) a rendszer többi részét a lehető legkevésbé érinti (a pontos korlátokat lásd: 8.2).
- **Explicit jogosultság-ellenőrzés minden erőforrás-elérési ponton** (NFR-3): a fájlokhoz/mappákhoz való hozzáférés soha nem implicit, minden végpont explicit guard-on (őrfeltételen) megy keresztül.
- **Konténerenkénti felelősség-elkülönítés** (NFR-1): minden fő komponens (frontend, backend, adatbázis, reverse proxy) önálló, egymástól függetlenül újraindítható/frissíthető konténer.

## 4.2 Komponensdiagram

A rendszer az alábbi fő komponensekből épül fel (forrás: [diagrams/komponens-diagram.mmd](diagrams/komponens-diagram.mmd)). Az ábra a végleges rendszert mutatja: a médiakönyvtár (`MediaLibraryModule`) a 10., a lomtár és a keresés (`TrashModule`, `SearchModule`) a 12. fejezetben került be, ugyanebbe a rétegzett szerkezetbe.

```mermaid
%% Komponensdiagram - otthoni média- és fájlszerver (BenzoLak), a végleges rendszer.
%% A konténerek a docker-compose.yml szolgáltatásai; a backenden belüli nyilak a
%% NestJS-modulok tényleges függőségei (*.module.ts importok és injektált szolgáltatások).
%% Renderelhető: https://mermaid.live vagy VS Code Mermaid preview
flowchart TB
    B["Böngésző"]

    subgraph HOST["Otthoni szerver - Docker Compose"]
        direction TB
        N["nginx konténer<br/>reverse proxy, egyetlen belépési pont"]
        FE["frontend konténer<br/>Next.js szerver"]

        subgraph BE["backend konténer - NestJS"]
            direction TB
            subgraph ONALLO["Önálló modulok"]
                direction LR
                AUTH["AuthModule<br/>regisztráció, bejelentkezés, JWT"]
                USERS["UsersModule<br/>profil, admin, felhasználókereső"]
                SEARCH["SearchModule<br/>névtöredékes keresés"]
                TRASH["TrashModule<br/>lomtár"]
            end
            subgraph RES["Erőforrás-modulok"]
                direction LR
                FOLDERS["FoldersModule<br/>mappák"]
                FILES["FilesModule<br/>feltöltés, letöltés, másolás"]
                MEDIA["MediaModule<br/>miniatűr, stream, átalakítás"]
                LIB["MediaLibraryModule<br/>szkennelés, OMDb-kliens"]
            end
            subgraph INFRA["Közös szolgáltatások"]
                direction LR
                PERM["PermissionsModule<br/>ResourceAccessGuard, megosztás"]
                STORAGE["StorageModule<br/>StorageService"]
                PRISMA["PrismaModule<br/>PrismaService - minden modul<br/>ezen keresztül éri el az adatbázist"]
            end
        end

        DB[("postgres konténer<br/>PostgreSQL 16")]
        VOL[/"media_storage kötet<br/>fájlok, miniatűrök, átalakított videók, borítók"/]
    end

    OMDB["OMDb API<br/>opcionális, külső szolgáltatás"]

    B -- "HTTP, 8080-as port" --> N
    N -- "/ (oldalak)" --> FE
    N -- "/api/" --> BE
    TRASH -- "FoldersService, FilesService" --> RES
    RES -. "jogosultság-ellenőrzés" .-> PERM
    RES -- "fájlműveletek" --> STORAGE
    LIB -. "cím + év" .-> OMDB
    PRISMA --> DB
    STORAGE --> VOL
```

### 4.2.1 Komponensek felelőssége

| Komponens | Felelősség |
|---|---|
| **Next.js frontend** | Önálló konténerben futó Next.js szerver: az oldalak kezdeti HTML-jét állítja elő, az adatok betöltése és minden interakció (feltöltés, navigáció) a böngészőben, kliensoldalon fut (9. fejezet). |
| **Nginx** | Egyetlen belépési pont a szerver felé: a `/api/` alatti kéréseket a backendhez, minden mást a frontendhez továbbítja; nagy fájlok (feltöltés/letöltés) pufferelés nélküli proxyzása. |
| **AuthModule** | Regisztráció, bejelentkezés, JWT access/refresh token kibocsátás és érvényesítés. |
| **UsersModule** | Felhasználói profilok, admin által végzett felhasználókezelés, a megosztás felhasználókeresője (12. fejezet). |
| **FoldersModule / FilesModule** | Mappa- és fájlműveletek (létrehozás, listázás, átnevezés, mozgatás, törlés, fel-/letöltés) végrehajtása, a `StorageService`-en és a jogosultsági rétegen keresztül. |
| **MediaModule** | Média-specifikus műveletek: miniatűr-generálás (`sharp`/`fluent-ffmpeg`), HTTP range-request alapú streaming végpontok, hangsáv-váltás és lejátszhatóvá alakítás (8. és 13. fejezet). |
| **MediaLibraryModule** | Film- és sorozatkönyvtárak: szkennelés, fájlnév-elemzés, opcionális OMDb-metaadat (10. fejezet). |
| **SearchModule** | Névtöredékes keresés a saját és a közvetlenül megosztott tartalomban (12. és 14. fejezet). |
| **TrashModule** | A lomtár listázása és ürítése a mappa- és fájlszolgáltatásokon keresztül (12. fejezet). |
| **PermissionsModule** | Központi jogosultság-ellenőrzési logika (NestJS Guard-ok formájában) és a megosztás, amelyet a Folders/Files/Media/MediaLibrary modulok egyaránt felhasználnak – elkerülve a jogosultsági logika duplikálását. |
| **StorageService** | A fájlrendszer-műveleteket (írás, olvasás, stream megnyitása, törlés) egy helyre gyűjtő szolgáltatás; a helyi lemezt (Docker volume) használja. |
| **PrismaService** | Az adatbázis-hozzáférés egyetlen pontja (globális `PrismaModule`); minden modul ezen keresztül éri el a PostgreSQL-t. |
| **PostgreSQL** | Perzisztens adattárolás (felhasználók, mappa-/fájl-metaadatok, jogosultságok) – részletesen az 5. fejezetben. |

## 4.3 Rétegek a backend konténeren belül

A NestJS keretrendszer natívan támogatja a modulokra és dependency injection-re épülő rétegzést, ami a jelen projekt architektúra-tervezési céljaihoz (NFR-7) kifejezetten illeszkedik:

1. **Controller réteg** – HTTP-specifikus: kérés validáció (DTO-k, `class-validator`), útvonal-definíció, státuszkódok. Nem tartalmaz üzleti logikát.
2. **Service réteg** – az üzleti logika (pl. „csak akkor engedjük a törlést, ha a felhasználó tulajdonos vagy EDIT jogosultsággal rendelkezik”) ide kerül, HTTP-független módon – ezáltal egységtesztelhető a keretrendszer nélkül is (lásd 16. fejezet).
3. **Adatelérési réteg (Prisma repository-szerű használata)** – az adatbázis-lekérdezések a service rétegen keresztül, Prisma Client segítségével valósulnak meg.
4. **Guard réteg (több modulon átívelő, cross-cutting)** – a `PermissionsModule` guard-jai minden erőforrás-elérési kérésnél lefutnak, még mielőtt a kérés a kontroller metódusához érne.

## 4.4 Kulcsfontosságú működési folyamatok

### 4.4.1 Fájlfeltöltés

1. A frontend `multipart/form-data` kérést küld a célmappa `/api/folders/:folderId/files` végpontjára, a JWT access tokennel.
2. A `JwtAuthGuard` ellenőrzi a tokent, a `ResourceAccessGuard` pedig azt, hogy a felhasználó írási (`EDIT`) joggal rendelkezik-e a célmappához (8.3).
3. A `FilesModule` a `StorageService`-en keresztül a lemezre írja a fájlt (egyedi, ütközésmentes `storageKey` alatt), majd a metaadatokat (`name`, `mimeType`, `sizeBytes`, `storageKey`, `folderId`, `ownerId`) a `FILE` táblába menti.
4. Kép/videó típus esetén a `MediaModule` aszinkron módon miniatűrt generál, és a `thumbnailKey` mezőt frissíti.

### 4.4.2 Média streamelés (video/audio)

1. A frontend lejátszó `<video>`/`<audio>` eleme HTTP `Range` fejléccel kéri le a `/api/media/:fileId/stream` végpontot.
2. A guard-ok ellenőrzik a hozzáférési jogosultságot.
3. A `MediaModule` a `StorageService`-től egy olvasási stream-et nyit a kért bájttartományra, és `206 Partial Content` válasszal, a megfelelő `Content-Range` fejléccel küldi vissza – így a böngésző a teljes fájl letöltése nélkül, tetszőleges pozícióról tudja folytatni/kezdeni a lejátszást (NFR-5).

### 4.4.3 Megosztás

1. A tulajdonos egy fájlt vagy mappát egy másik regisztrált felhasználóval oszt meg, olvasási (`VIEW`) vagy szerkesztési (`EDIT`) joggal (`POST /api/files/:id/permissions`, illetve `POST /api/folders/:id/permissions`).
2. A backend egy `PERMISSION` rekordot hoz létre a megosztott erőforrásra (5. fejezet).
3. A megosztott felhasználó kéréseinél a `ResourceAccessGuard` ezt a rekordot ellenőrzi; mappa esetén a jog a mappa teljes tartalmára öröklődik (12.2).

> **Megjegyzés:** az eredeti terv hitelesítés nélküli, nyilvános megosztási linket is tartalmazott (FR-6), opcionális jelszóval és lejárati idővel, kriptográfiailag véletlenszerű tokennel (`SHARE_LINK` tábla, 5. fejezet). Az adatmodell elkészült, a végpontok azonban nem; a funkció a 17.4 alfejezetben továbbfejlesztési lehetőségként szerepel.

## 4.5 Miért ez a rétegfelosztás? – architekturális döntés indoklása

Az alternatíva egy monolitikus, réteg nélküli Express alkalmazás lett volna, amely gyorsabban indítható, de:

- nem kényszerít ki egyértelmű határokat a HTTP-kezelés, az üzleti logika és az adatelérés között, ami a kódbázis növekedésével nehezen tesztelhető, nehezen karbantartható struktúrához vezet;
- nem ad natív, konvencionális keretet a modulokon átívelő feladatok (hitelesítés, jogosultság-ellenőrzés, naplózás) újrafelhasználására.

A NestJS modulrendszere és dependency injection mechanizmusa ezzel szemben kikényszeríti a rétegzést, és a `PermissionsModule` guard-jainak minden erőforrás-modulban (Folders, Files, Media) egységes újrafelhasználását teszi lehetővé – ez közvetlenül szolgálja az NFR-7 (karbantarthatóság/bővíthetőség) követelményt, és – a 2. fejezetben bemutatott Immich-mintához hasonlóan – iparágban bevált, jól dokumentálható architektúrát eredményez.

Az 5. fejezet ezen az architekturális vázon belül részletezi az adatmodellt (entitások, kapcsolatok), a 6. fejezet pedig a backend tényleges implementációjának megkezdésekor tér ki a projekt-scaffold és a Docker-integráció konkrét lépéseire.
