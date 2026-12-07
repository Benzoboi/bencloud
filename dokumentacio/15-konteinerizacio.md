# 15. Konténerizáció

## 15.1 Áttekintés és lefedett követelmények

A rendszer minden komponense – adatbázis, backend, frontend, reverse proxy – Docker konténerben fut, egyetlen `docker compose up` paranccsal indítható (NFR-1). Ez a fejezet a teljes megoldást mutatja be összefüggően: a szolgáltatások közötti kapcsolatokat, a build-folyamatot és a konténerizált futtatás során a fejlesztés közben ténylegesen felmerült, a Windows/WSL2/Docker Desktop fejlesztői környezethez köthető problémákat és megoldásukat.

A gyakorlati alapok – a két szolgáltatás többlépcsős (multi-stage) Dockerfile-ja, valamint a build/futtatás közben a 6. fejezet óta rejtve maradt három hiba feltárása és javítása – már a 8.7 alfejezetben elkészültek; ezt a fejezetet nem ismétli meg, csak épít rá. Az architektúra futásidejű, modulszintű nézetét a [komponens-diagram.mmd](diagrams/komponens-diagram.mmd) (4. fejezet) mutatja; ez a fejezet az ábrán nem szereplő, kifejezetten a build- és üzemeltetési réteget (image-rétegek, indítási sorrend, konfiguráció) egészíti ki.

## 15.2 A szolgáltatások és a `docker-compose.yml`

A [docker-compose.yml](../app/docker-compose.yml) négy szolgáltatást definiál:

| Szolgáltatás | Forrás | Szerep | Újraindítás |
|---|---|---|---|
| `postgres` | `postgres:16-alpine` hivatalos image | Adatbázis, névvel ellátott kötetben (`postgres_data`) | `unless-stopped` |
| `backend` | `./backend` – saját Dockerfile | NestJS API, adatbázis-migráció induláskor | `unless-stopped` |
| `frontend` | `./frontend` – saját Dockerfile | Next.js szerver (SSR + statikus eszközök) | `unless-stopped` |
| `nginx` | `nginx:alpine` hivatalos image | Reverse proxy, egyetlen belépési pont a hoszt felé | `unless-stopped` |

Az `unless-stopped` újraindítási szabály a gépet érő váratlan esemény (áramkimaradás, Docker Desktop/WSL2 újraindulás – lásd 15.6 alfejezet) után is automatikusan visszaállítja a szolgáltatásokat, kivéve, ha valaki kifejezetten leállította azokat – ez egy otthoni szerverkörnyezetben (NFR-1) alapvető elvárás egy asztali fejlesztői gépen futó, éjjel-nappal elérhető szolgáltatáshoz képest.

### Nevesített kötetek – a tartalom túléli a konténert

```yaml
volumes:
  postgres_data:
  media_storage:
```

A `postgres` a saját adatkönyvtárát, a `backend` pedig a `StorageService` (8.2 alfejezet) által kezelt teljes fájltárolást (`/data/storage`) egy-egy névvel ellátott Docker-kötetbe írja. Ez a döntés teszi lehetővé, hogy egy `docker compose down` (a konténerek eltávolítása) – amit a fejlesztés során, konfiguráció-változtatás után rendszeresen végre kellett hajtani – **ne** törölje a feltöltött fájlokat és az adatbázis tartalmát; csak egy explicit `docker compose down -v` (a kötetek törlésével) tenné ezt.

### Indítási sorrend és egészségellenőrzés

```yaml
backend:
  depends_on:
    postgres:
      condition: service_healthy
```

A `depends_on` önmagában csak azt garantálná, hogy a `postgres` konténer *elindult* – nem azt, hogy már fogad is kapcsolatokat (a Postgres induláskor még végez belső inicializálást). A `condition: service_healthy` a `postgres` szolgáltatás saját `healthcheck`-jéhez köti a `backend` indítását:

```yaml
healthcheck:
  test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}"]
  interval: 5s
  timeout: 5s
  retries: 10
```

Enélkül a `backend` konténer induláskor lefutó `npx prisma migrate deploy` (lásd 15.3 alfejezet) egy még fel nem álló adatbázis ellen próbálna kapcsolódni, és hibával leállna – ez a Compose indítási sorrendjének explicit deklarálása nélkül egy gyors gépen ritkán, egy lassabb induláson (pl. első indításkor, üres kötettel) viszont rendszeresen bekövetkezne.

### Környezeti változók – `.env`, sosem commitolva

A titkok (jelszavak, JWT-aláíró kulcsok, OMDb API-kulcs) egy, a verziókezelésből kizárt `.env` fájlból érkeznek, amelyet a Compose automatikusan beolvas. A repóban csak egy [`.env.example`](../app/.env.example) sablon szerepel, `change_me` jelölésű helyőrző értékekkel – ez dokumentálja, milyen változókat kell beállítani, konkrét titok elárulása nélkül. A backend oldalon a kötelező változók hiánya `getRequiredEnv` ([env.ts](../app/backend/src/common/env.ts)) által azonnal, jól érthető hibaüzenettel buktatja el az indulást, nem egy később, futás közben jelentkező, nehezebben visszavezethető hibával.

## 15.3 Többlépcsős (multi-stage) Dockerfile-ok

Mindkét szolgáltatás Dockerfile-ja két lépcsőre (stage) bomlik: egy **build**-lépcsőre, amely a teljes fejlesztői eszközkészletet (TypeScript-fordító, `devDependencies`) tartalmazza, és egy **runtime**-lépcsőre, amely csak a ténylegesen futtatáshoz szükséges, lefordított kimenetet és a production függőségeket kapja meg. A végső image ezért jelentősen kisebb, és nem tartalmazza a forráskódot vagy a build-eszközöket.

### Backend

A [Dockerfile](../app/backend/Dockerfile) build-lépcsője telepíti a függőségeket, legenerálja a Prisma klienst, majd lefordítja a TypeScript-forráskódot. A runtime-lépcső – a 8.7 alfejezetben dokumentált három hibajavítást már tartalmazó formájában – Alpine Linuxra épül, natív `ffmpeg`-et telepít (a `MediaModule` videó-feldolgozásához, 8.6/13.2 alfejezet), csak a production függőségeket telepíti (`npm ci --omit=dev`), és a lefordított kimenet mellé kifejezetten átmásolja a `prisma.config.ts`-t is. Az induláskor lefutó parancs (`npx prisma migrate deploy && node dist/src/main.js`) minden konténerindításkor alkalmazza a még le nem futtatott adatbázis-migrációkat, mielőtt elindulna maga az alkalmazás – így egy új verzió telepítése sosem hagyhat elavult sémát maga után.

### Frontend

A [Dockerfile](../app/frontend/Dockerfile) build-lépcsője a Next.js **standalone** kimeneti módot használja (`next.config.ts`, `output: "standalone"`) – ez a runtime-lépcső számára egy önálló, a teljes `node_modules`-t nem igénylő, minimális futtatható szervert állít elő. A runtime-lépcső ezért csak három dolgot másol át: a statikus eszközöket (`public/`), az önálló szervert (`.next/standalone`) és a build által generált statikus JS/CSS-csomagokat (`.next/static`) – nincs szükség sem `npm install`-ra, sem a forráskódra a végső image-ben.

Mindkét Dockerfile `node:22-alpine` alapképet használ mindkét lépcsőben – az Alpine választása (a teljes Debian/Ubuntu alapú image-ekkel szemben) egy otthoni szerver szempontjából releváns image-méretet és letöltési időt eredményez.

## 15.4 nginx mint egyetlen belépési pont

Az [nginx.conf](../app/nginx/nginx.conf) egyetlen, a hoszt felé nyitott portra (`HTTP_PORT`, fejlesztés közben 8080) fogad minden kérést, és útvonal alapján szétosztja azokat:

| Útvonal-minta | Cél | Miért |
|---|---|---|
| `/api/*` | `backend` szolgáltatás | A NestJS `setGlobalPrefix('api')` (6. fejezet) hívása pontosan erre az elágazásra van felkészítve |
| minden más | `frontend` szolgáltatás | Next.js SSR/statikus kiszolgálás |

Ez a felosztás teszi lehetővé, hogy a kliens (böngésző) szemszögéből egyetlen origin (`http://<hoszt>:<port>`) létezzen – nincs szükség CORS-konfigurációra a frontend és a backend között, mert a böngésző sosem lát két különböző portot/domaint.

Két konfigurációs részlet külön indoklást igényel:

- **Pufferelés kikapcsolása.** A `/api/` útvonalon a `proxy_request_buffering off` és a `proxy_buffering off` együtt teszi lehetővé a nagy fájlok feltöltését (13.3 alfejezet) és a médiastreamelést (NFR-5, HTTP range-requestek) közvetlen továbbítással. Pufferelt módban az nginx egy feltöltés teljes kéréstörzsét előbb a saját ideiglenes fájljába írná, és csak utána adná tovább a backendnek – egy sok gigabájtos fájlnál ez ugyanekkora többlet-lemezterületet és jelentős késleltetést jelentene –, a válaszokat pedig köztes pufferekben, szükség esetén ideiglenes fájlokban tárolná. A `/` (frontend) útvonalon a `proxy_buffering off` az `X-Accel-Buffering: no` fejléccel együtt a Next.js App Router szerveroldali streamelését (részleges HTML-válasz fokozatos küldése) engedi végig, a hivatalos self-hosting ajánlás szerint.
- **Nagyvonalú időtúllépések a `/api/` útvonalon** (`client_body_timeout`, `proxy_read_timeout`, `proxy_send_timeout`, 1 óra) – indoklásukat a 13.3 alfejezet részletezi: ezek a korlátok két egymást követő olvasás vagy írás közötti szünetre vonatkoznak, és egy otthoni feltöltési sávszélességen akár órákig tartó átvitel közben egy percnél hosszabb átmeneti akadás is előfordulhat, amit az nginx 60 másodperces alapértelmezése megszakítana.

## 15.5 Fejlesztés és teszt közben használt kiegészítések

A médiakönyvtár OMDb-integrációjának végponttól végpontig tartó tesztje (10.8 alfejezet) egy helyi OMDb mock-szervert használt éles API-hívások helyett. Ehhez nem a fő `docker-compose.yml`-t módosítottuk, hanem egy külön, csak a teszt idejére alkalmazott Compose override-fájlt, amely a `backend` szolgáltatás `OMDB_API_KEY`/`OMDB_BASE_URL` környezeti változóit a mock szerver címére (`host.docker.internal`) állította. Ez a minta – a fő konfiguráció változatlanul hagyása, a teszteléshez szükséges eltérések egy külön, nem commitolt rétegben – a Compose beépített, több `-f` kapcsolóval kombinálható fájl-rétegzési mechanizmusára épül, és elkerüli, hogy a tesztkörnyezet sajátosságai bármikor véletlenül bekerüljenek az éles konfigurációba.

## 15.6 A Windows/WSL2/Docker Desktop fejlesztői környezet sajátosságai

A fejlesztés Windows alatt, Docker Desktop WSL2 háttérrendszerén zajlott – ez a környezet négy, valós hibakereséssel járó jelenséget mutatott, amelyek egyike sem az alkalmazás kódjának hibája. Hármuk a Windows/WSL2/Docker Desktop környezet sajátossága, és egy éles, natív Linux-gazdagépen (ami az NFR-1 szerinti tényleges otthoni szerver-üzemeltetés célja) nem jelentkezne; a negyedik, az nginx állott upstream-kapcsolata viszont az nginx platformfüggetlen viselkedéséből fakad.

### Windows által lefoglalt porttartomány

A Hyper-V/WinNAT egész TCP-porttartományokat foglal le dinamikusan (`netsh interface ipv4 show excludedportrange protocol=tcp`). A 10.9 alfejezetben leírtak szerint ez a Postgres hoszt oldali portleképezését hiúsította meg (`bind: access permission violation`) – a `POSTGRES_HOST_PORT` az ütköző 55432 helyett 15432-re változott, az okot és a diagnosztikai parancsot a `.env.example` is rögzíti.

### Az nginx állott upstream-kapcsolata

A 11.10 és 12.10 alfejezetben leírtak szerint egy `backend`/`frontend` konténer újraépítése (`docker compose up -d --build`) új IP-címet oszt a konténernek a Docker-hálózaton belül, az nginx viszont az `upstream` blokkban megadott szolgáltatásnevet csak induláskor oldja fel, és utána a régi címet használja tovább – emiatt egy újraépítés után az `/api/*` kérések a régi, már nem létező konténer felé irányultak, amíg az nginxet is újra nem indítottuk (`docker compose restart nginx`). Ez a lépés minden újraépítés után rutinná vált. A jelenség nem Windows-specifikus: natív Linux-gazdagépen is ugyanígy jelentkezik, tartós megoldása az nginx futásidejű névfeloldásának (`resolver`) beállítása lenne.

### Windows-os `curl` és a konzol kódlapja

A 11.10 alfejezetben leírtak szerint a Windows-os `curl` a parancssori argumentumokat a konzol aktuális kódlapján adja át, nem UTF-8-ban – egy ékezetes mappanevet tartalmazó API-teszt ezért csak akkor küldte helyesen a nevet, ha az egy explicit UTF-8 kódolású fájlból, nem közvetlenül a parancssorból érkezett.

### WSL2 hálózati leállás és lemezterület-kimerülés hosszú munkamenet után

A 13.5 alfejezetben leírt jelenség – a `wslrelay.exe` hálózati kapcsolatainak felhalmozódása sok, egymást követő konténer-újraépítés után, illetve a Docker Desktop WSL2 motorjának teljes elérhetetlenné válása – egy **negyedik**, ennél is alapvetőbb okra vezethető vissza: a Docker Desktop WSL2 virtuális lemeze (`docker_data.vhdx`) a Windows-hoszt `C:` meghajtóján, nem a projekt `D:` meghajtóján helyezkedik el, és dinamikusan növekszik. Egy valódi, nagyméretű (11 GB-os) fájl feltöltésének tesztelésekor a virtuális lemez a hoszt `C:` meghajtójának szabad helyéből próbált tovább növekedni; amikor ez elfogyott, a lemez-írási művelet elakadt, ami a teljes WSL2 virtuális gépet – és vele minden konténert – lefagyasztotta. A jelenség tünete (a feltöltés kb. 70%-on megállt, utána a teljes rendszer elérhetetlenné vált) így nem hálózati, hanem lemezterület-kimerülési hiba volt, amit csak a hoszt `C:` meghajtóján felszabadított hely, illetve – a probléma azonnali elhárításához – a gép újraindítása oldott meg.

**Tanulság:** egy Windows/WSL2 alapú fejlesztői gépen a Docker Desktop adatlemezének mérete és elhelyezkedése (alapértelmezetten a rendszermeghajtón) önálló, a projekt lemezterületétől független korlát – ezt egy éles, natív Linux hoszton futó telepítésnél (ahol a Docker közvetlenül a hoszt fájlrendszerét használja, virtuális lemez nélkül) nem kellene figyelembe venni.

## 15.7 Korlátozások

- **A leírt jelenségek közül három Windows/WSL2/Docker Desktop-specifikus** – egy natív Linux-gazdagépen (ami az NFR-1 szerinti tényleges otthoni szerver-üzemeltetés célja) ezek nem jelentkeznének, dokumentálásuk elsősorban a fejlesztési folyamat hitelessége miatt indokolt. Az nginx állott upstream-kapcsolata viszont éles üzemben is jelentkezne: egy `backend`/`frontend` konténer újraépítése után az nginxet is újra kell indítani.
- **Nincs automatikus mentési (backup) stratégia** a `postgres_data`/`media_storage` kötetekhez – egy éles telepítésnél ez a legfontosabb továbbfejlesztési pont.
- **Nincs TLS/HTTPS-lezárás** az nginx szintjén – a jelenlegi konfiguráció egy megbízható otthoni hálózaton belüli használatot feltételez.
- **Nincs erőforrás-korlátozás** (CPU/memória) a Compose-szolgáltatásokon – egy, a 13.2 alfejezetben leírt teljes videó-újrakódolás elméletileg a teljes rendelkezésre álló CPU-t lefoglalhatja, más szolgáltatások rovására.
- **Nincs többgépes vagy orchestrátoros (Kubernetes/Swarm) skálázás** – ez tudatos, az NFR-1 egygépes, otthoni méretskálájú célkitűzésének megfelelő egyszerűsítés.

## 15.8 Következő lépés

A 16. fejezet a tesztelési stratégiát foglalja össze: hogyan illeszkedik egymáshoz a 6–14. fejezetben bevezetett három szint – unit tesztek, mock-szerveres/API-integrációs tesztek és böngészős (Playwright) tesztek –, és milyen összesített lefedettséget adnak a rendszer minőségbiztosításáról. A 17. fejezet az eredmények összegzésével és a továbbfejlesztési lehetőségek kijelölésével zárja a dolgozatot.
