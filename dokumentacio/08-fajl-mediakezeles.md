# 8. Fájl- és médiakezelés

## 8.1 Áttekintés és lefedett követelmények

A fejezet a `StorageModule`, a `FoldersModule`, a `FilesModule` és a `MediaModule` együttesét dokumentálja – ez a négy modul valósítja meg a fájl- és mappakezelés, illetve a médiafogyasztás teljes szerveroldali logikáját, a 4. fejezetben megtervezett architektúrára és a 7. fejezetben bemutatott hitelesítési/jogosultsági rétegre építve.

| Azon. | Követelmény | Megvalósítja |
|---|---|---|
| FR-8 | Fájlok feltöltése (egyesével/tömegesen), mappastruktúrába rendezve | `FilesModule` (`upload`), `FoldersModule` |
| FR-9 | Mappák létrehozása, átnevezése, mozgatása, törlése | `FoldersModule` |
| FR-10 | Saját és megosztott fájlok letöltése | `FilesModule` (`download`), `PermissionsService` |
| FR-11 | Automatikus miniatűr képekhez | `MediaModule` (`sharp`) |
| FR-12 | Automatikus előnézeti képkocka videókhoz | `MediaModule` (`fluent-ffmpeg`) |
| FR-13 | Videó/hang böngészőbeli, range-request alapú streamelése | `MediaModule` (`stream` végpont) |
| NFR-4 | Path traversal elleni védelem | `StorageService` (kétrétegű védelem, 8.2) |
| NFR-5 | HTTP range-request (206 Partial Content) streaming | `MediaModule` |
| NFR-6 | Lapozott listázás nagy mappák esetén | `FoldersService.listContents`/`listRoot` |
| NFR-7 | Cserélhető tárolási backend egyetlen tárolási szolgáltatás mögött | `StorageService` |

FR-14 (galéria-nézet böngészőben) és FR-15/FR-16 (keresés, EXIF-metaadat) frontend-, illetve „Could” prioritású funkciók – ezeket a 9. fejezet, az EXIF-adatok megjelenítését a 11. fejezet, a keresést pedig a 12. és a 14. fejezet tárgyalja.

## 8.2 `StorageService` – a fájlrendszeri absztrakció

A 4. fejezetben megtervezett `StorageService` ([storage.service.ts](../app/backend/src/storage/storage.service.ts)) az egyetlen komponens, amely a tárolási kulcsokat (pl. `originals/3f2a...c1.jpg`) lemezes útvonalakká oldja fel; a többi modul kulcsokkal dolgozik. Kivételt csak azok a hívások jelentenek, amelyek egy külső programnak (ffmpeg, ffprobe, sharp) adnak át fájlt: ezek a `toAbsolutePath()` metódussal kérnek útvonalat a `MediaModule`-ban, illetve a `FilesModule` fájlinformációs végpontjában (11. fejezet). Ez az NFR-7 (cserélhető tárolás) megvalósítása: egy objektumtárolóra való átálláskor a tárolási logika egy helyen cserélhető, a médiafeldolgozást viszont, mivel helyi fájlt igényel, ideiglenes letöltéssel kellene kiegészíteni.

**NFR-4 (path traversal védelem) két, egymástól független rétegben:**

1. **Kulcsgenerálás forrásoldalon** – a `buildKey()` sosem használja fel közvetlenül a felhasználó által megadott fájlnevet útvonalként; kizárólag egy szerver-generált `randomUUID()`-t, és abból is csak a kiterjesztést veszi át a klienstől (formai szűréssel: `/^\.[a-z0-9]{1,10}$/`).
2. **Feloldásoldali ellenőrzés** – a privát `resolvePath()` minden művelet előtt normalizálja a `root + key` útvonalat, és eldobja a kérést, ha az eredmény bármilyen módon (pl. `..` szegmensek révén) kilépne a tárolási gyökérből. Ez akkor is védelmet nyújt, ha egy jövőbeli hibás hívó kód mégis kliens-vezérelt kulcsot adna át.

```typescript
private resolvePath(key: string): string {
  const normalizedRoot = normalize(this.root);
  const resolved = normalize(join(this.root, key));
  if (resolved !== normalizedRoot && !resolved.startsWith(normalizedRoot + sep)) {
    throw new Error('Érvénytelen tárolási kulcs.');
  }
  return resolved;
}
```

**Feltöltés – örökbefogadás, nem újra-stream-elés.** A Multer (lásd 8.5) a feltöltött bájtokat a `StorageService.tempDir`-be írja lemezre (nem memóriába – ez nagy médiafájloknál, a nginx `client_max_body_size 2048M` beállításával összhangban, elengedhetetlen). A `StorageService.adopt()` ezt a már lemezen lévő fájlt egyetlen atomi `rename` hívással mozgatja a végleges kulcs alá:

```typescript
async adopt(tempPath: string, key: string): Promise<number> {
  const destination = this.resolvePath(key);
  await mkdir(dirname(destination), { recursive: true });
  await rename(tempPath, destination);
  const stats = await stat(destination);
  return stats.size;
}
```

Mivel a `tempDir` a tárolási gyökérrel azonos Docker volume-on belül van, a `rename` ugyanazon a fájlrendszeren belül történik – ez atomi és O(1) művelet, szemben azzal, ha a fájlt a memórián keresztül újra ki kellene írni.

## 8.3 A jogosultság-guard tényleges bekötése

A 7.7 alfejezet explicit módon jelezte, hogy a `PermissionsService.hasAccess` a 7. fejezet állapotában még nem volt guard-ként bekötve egyetlen végpontba sem. Ez a fejezet pótolja ezt: a `ResourceAccessGuard` ([resource-access.guard.ts](../app/backend/src/permissions/guards/resource-access.guard.ts)) egy `@RequireAccess({ resourceType, required, param })` dekorátorral ([require-access.decorator.ts](../app/backend/src/permissions/decorators/require-access.decorator.ts)) paraméterezhető, általános célú guard, amelyet a Folders/Files/Media kontrollerek egyaránt használnak:

```typescript
@Get(':id/contents')
@RequireAccess({ resourceType: 'FOLDER', required: 'VIEW' })
contents(@Param('id') id: string, @Query() pagination: PaginationQueryDto) { ... }
```

A guard az útvonal-paraméterből (`param` opció, alapértelmezetten `'id'`) kiolvassa az erőforrás-azonosítót, majd a `PermissionsService` `hasFolderAccess`/`hasFileAccess` metódusára delegál, amely lekérdezi a tulajdonost (`ownerId`), és ellenőrzi a közvetlen, a 12. fejezet óta pedig az örökölt jogosultságot is. Ezzel a `RolesGuard` (7.5 alfejezet – „milyen típusú műveletet végezhet a felhasználó”) és a `ResourceAccessGuard` („melyik konkrét erőforráshoz fér hozzá”) két, egymást kiegészítő, deklaratív ellenőrzési réteget alkot, dekorátorokkal kifejezve – egyetlen kontroller-metódusnak sem kell kézzel `if`-eket írnia a jogosultság-ellenőrzéshez.

**Korlát, amit tudatosan vállaltunk:** a guard csak az útvonal-paraméterben szereplő erőforrásra alkalmazható közvetlenül. Amikor egy művelet egy *másik* erőforrásra hivatkozik a kérés törzsében (pl. mappa létrehozásakor a `parentId`, vagy fájl áthelyezésekor a cél `folderId`), az ellenőrzést a service réteg végzi el közvetlen `PermissionsService.hasAccess` hívással (lásd 8.4, 8.5). Ez a kétféle ellenőrzési útvonal (deklaratív guard vs. explicit service-hívás) tudatos, dokumentált kompromisszum, nem inkonzisztencia.

## 8.4 `FoldersModule`

A `FoldersController` ([folders.controller.ts](../app/backend/src/folders/folders.controller.ts)) hat végpontot definiál. Egy routing-részlet említést érdemel: a `GET /api/folders/root` statikus útvonalnak a `GET /api/folders/:id` elé kell kerülnie a kontrollerben deklarálva, különben az Express-router a `root` szegmenst mappa-azonosítóként próbálná értelmezni.

**Gyökér vs. tartalom.** Mivel az 5. fejezetben rögzített séma szerint a `File.folderId` kötelező mező (fájl sosem létezhet mappa nélkül), a gyökérszint (`GET /folders/root`) kizárólag a felhasználó saját, legfelső szintű mappáit listázza – fájlok csak egy konkrét mappa tartalmában (`GET /folders/:id/contents`) jelenhetnek meg. A két lista (al-mappák, fájlok) egymástól függetlenül, azonos `page`/`pageSize` ablakkal lapozódik (`PaginationQueryDto`, NFR-6) – ez a home-szerver méretskálán (jellemzően néhány tucat–száz elem/mappa) nem indokol egységes, kurzoralapú lapozást a kétféle entitás között.

**Áthelyezés vs. átnevezés – eltérő jogosultsági szint.** A `FoldersService.update()` ([folders.service.ts](../app/backend/src/folders/folders.service.ts)) megkülönbözteti a két műveletet:

```typescript
if (dto.parentId !== undefined) {
  if (folder.ownerId !== user.userId) {
    throw new ForbiddenException('Csak a mappa tulajdonosa helyezheti át azt.');
  }
  if (dto.parentId !== null) {
    await this.assertAccess(user, dto.parentId, 'EDIT');
    await this.assertNotCyclic(folderId, dto.parentId);
  }
}
```

Az átnevezés bárkinek elérhető, akinek EDIT jogosultsága van a mappához (guard-szinten ellenőrizve). Az áthelyezés (`parentId` módosítás) ugyanakkor a teljes al-fát átstrukturálja a mappahierarchiában, ezért tudatosan a **tulajdonosra korlátozzuk** – egy megosztott mappában EDIT jogosultsággal rendelkező felhasználó szerkesztheti a tartalmat, de nem szervezheti át a tulajdonos mappastruktúráját.

**Körkörös hivatkozás elleni védelem.** Mivel a `Folder` önhivatkozó fastruktúra (5. fejezet), ha egy mappát a saját almappájába helyeznénk, az végtelen ciklust eredményezne a fa bejárásakor és – a `onDelete: Cascade` miatt – törlésekor is. Az `assertNotCyclic()` a célmappától felfelé, a gyökérig bejárja a `parentId` láncot, és eldobja a kérést, ha a mozgatandó mappa azonosítóját megtalálja az úton.

**Rekurzív törlés és fizikai fájlok.** A Prisma séma `onDelete: Cascade` szabálya az adatbázis-sorokat (al-mappák, fájl-metaadatok) automatikusan törli, de a lemezes tartalmat (eredeti fájlok, miniatűrök) nem. A `FoldersService.remove()` ezért egy rekurzív CTE-vel (`WITH RECURSIVE`) előbb összegyűjti a teljes részfa alatti fájlok tárolási kulcsait, a `StorageService`-en keresztül törli a fizikai állományokat, és csak ezután indítja el az adatbázis-szintű (kaszkádoló) törlést:

```sql
WITH RECURSIVE subtree AS (
  SELECT id FROM "Folder" WHERE id = ${folderId}
  UNION ALL
  SELECT f.id FROM "Folder" f INNER JOIN subtree s ON f."parentId" = s.id
)
SELECT "storageKey", "thumbnailKey" FROM "File" WHERE "folderId" IN (SELECT id FROM subtree)
```

## 8.5 `FilesModule`

**Multer-integráció DI-n keresztül.** A feltöltés Multer `diskStorage`-t használ (nem memóriát), amelynek célmappáját ([files.module.ts](../app/backend/src/files/files.module.ts)) a `MulterModule.registerAsync` biztosítja, a `StorageService`-t dependency injectionnel megkapva:

```typescript
MulterModule.registerAsync({
  useFactory: (storage: StorageService) => ({
    storage: diskStorage({
      destination: storage.tempDir,
      filename: (_req, _file, callback) => callback(null, randomUUID()),
    }),
    limits: { fileSize: MAX_UPLOAD_BYTES },
  }),
  inject: [StorageService],
}),
```

Ez a NestJS-idiomatikus megoldás (`FileInterceptor('file')` a kontrollerben a `MULTER_MODULE_OPTIONS` tokent injektálja) elkerüli, hogy a Multer-konfiguráció statikus dekorátor-argumentumként, a `StorageService`-től függetlenül, közvetlen környezeti változó-olvasással kelljen felépíteni.

**Végpont-elhelyezés.** A feltöltés a mappa-erőforrás alá ágyazott útvonalon történik (`POST /api/folders/:folderId/files`), hogy a `@RequireAccess({ resourceType: 'FOLDER', required: 'EDIT', param: 'folderId' })` a célmappára ellenőrizhesse a jogosultságot – a többi fájlművelet (`GET/PATCH/DELETE /api/files/:id`) közvetlenül a fájl-erőforrásra hivatkozik.

**Áthelyezés – miért nem tulajdonos-korlátos, ellentétben a mappákkal.** A `FilesService.update()` ([files.service.ts](../app/backend/src/files/files.service.ts)) a fájl célmappára vonatkozó EDIT jogosultságot ellenőrzi, de – a mappák áthelyezésével ellentétben (8.4) – ezt **nem korlátozza a fájl tulajdonosára**. Az indoklás: egy fájl mozgatása nem érint más erőforrásokat (nincsenek „gyermekei”, amelyek átstrukturálódnának), így ugyanolyan blast radius-szal jár, mint egy tartalom-szerkesztés – ezért elegendő hozzá az EDIT jogosultság mindkét oldalon (forrásfájl + célmappa).

**Biztonságos letöltési fejléc.** A `download()` végpont a `Content-Disposition` fejlécet a `buildContentDisposition()` segédfüggvénnyel ([content-disposition.ts](../app/backend/src/common/content-disposition.ts)) állítja elő, amely az RFC 6266 és az RFC 8187 (a korábbi RFC 5987 utódja) szerint kezeli a nem-ASCII (ékezetes) fájlneveket, és az ASCII fallback változatból eltávolítja a vezérlőkaraktereket – enélkül egy CR/LF karaktereket tartalmazó fájlnév fejléc-injektálásra adna módot.

**`BigInt` és JSON – egy könnyen elnézhető hiba.** A `File.sizeBytes` mező a Prisma sémában `BigInt` (5. fejezet), amelyet Node natív `JSON.stringify` **nem** tud szerializálni (`TypeError: Do not know how to serialize a BigInt`). A `serializeFileSummary()` segédfüggvény ([serialize-file.ts](../app/backend/src/common/serialize-file.ts)) ezért minden API-válaszban `string`-gé alakítja – nem `number`-ré, hogy tetszőlegesen nagy fájlméret esetén se veszítsünk pontosságot (egy `number`-ré alakítás 2^53 bájt, azaz kb. 9 petabájt felett már pontosságot veszítene, ami elméletileg irreális, de a `string` forma ugyanolyan egyszerűen kezelhető a frontend oldalon, és teljesen kockázatmentes).

## 8.6 `MediaModule`

**Miniatűr-generálás – „fire-and-forget”.** A feltöltés HTTP-válasza nem várja meg a miniatűr elkészültét (4. fejezet, 4.4.1 – „aszinkron módon”): a `FilesService.upload()` a `MediaService.generateThumbnailAsync()`-ot hívja, amely a `.catch()`-csel elfogott hibát csupán naplózza:

```typescript
generateThumbnailAsync(file: ThumbnailableFile): void {
  this.generateThumbnail(file).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    this.logger.warn(`Miniatűr-generálás sikertelen (fileId=${file.id}): ${message}`);
  });
}
```

Ez tudatos döntés az FR-11/FR-12 („Should”) és az FR-8 („Must”) prioritási különbsége alapján: egy sérült/ismeretlen kodekű fájl miatt sikertelen miniatűr-generálás **nem** hiúsíthatja meg magát a feltöltést – a `thumbnailKey` egyszerűen `null` marad, a kliens (9. fejezet) pedig ez esetben helyettesítő ikont jelenít meg. Ezt a viselkedést a fejlesztés közbeni manuális teszt (8.9) egy szándékosan hibás teszt-kép feltöltésével közvetlenül igazolta is.

**Kép- és videó-előnézet egységes kimenete.** Mindkét bemeneti típus (kép: közvetlenül; videó: egy kinyert képkockán keresztül) végül `sharp`-pal kerül egységesen `webp` formátumra hozva ([media.service.ts](../app/backend/src/media/media.service.ts)):

```typescript
if (isImage) {
  await sharp(sourcePath)
    .resize(THUMBNAIL_MAX_DIMENSION, THUMBNAIL_MAX_DIMENSION, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(thumbnailPath);
} else {
  const framePath = await this.extractVideoFrame(sourcePath);
  try {
    await sharp(framePath) /* ...ugyanaz a resize+webp lánc... */;
  } finally {
    await rm(framePath, { force: true });
  }
}
```

Ennek előnye, hogy a `MediaController.thumbnail()` végpont mindig azonos `Content-Type: image/webp`-t szolgál ki, függetlenül az eredeti fájl típusától – a kliensnek nem kell a forrás MIME-típusa alapján elágaznia a miniatűr megjelenítésekor.

**Videó-képkocka kinyerése – miért a hossz 10%-a, nem egy fix időbélyeg.** A `fluent-ffmpeg` `.screenshots({ timestamps: ['10%'] })` hívása belsőleg `ffprobe`-bal lekérdezi a videó hosszát, és ehhez viszonyítva számítja ki az időbélyeget. Egy fix, abszolút időbélyeg (pl. mindig az 1. másodperc) rövid (1 másodpercnél rövidebb) videóknál hibázna; a százalékos időbélyeg emellett jellemzően elkerüli a klipek elején gyakori fekete/átmeneti kezdőképkockákat is.

**Streamelés – range-request kezelés kézzel, `@Res()`-en keresztül.** Az FR-13/NFR-5 megvalósításához a `MediaController.stream()` ([media.controller.ts](../app/backend/src/media/media.controller.ts)) a NestJS válasz-absztrakcióját megkerülve, közvetlenül az Express `Response` objektumon keresztül ír fejléceket és stream-eli a választ – így a végpont maga állítja elő a `Content-Range` fejlécet, valamint a `206`-os, érvénytelen tartománynál a `416`-os választ, a lemezről olvasott adatfolyamot pedig pufferelés nélkül vezeti a válaszba, a teljes fájl soha nem kerül a memóriába. A `@Res()` használata mellett is érvényben marad a NestJS kivétel-kezelése (pl. a `ResourceAccessGuard` vagy a `findFileOrThrow` által dobott `NotFoundException` továbbra is helyesen szerializálódik JSON hibaválasszá) – ez csak a *sikeres* válasz kézi összeállítására vonatkozik.

Érvénytelen `Range` fejléc (pl. a fájlméretet meghaladó tartomány) esetén a végpont szabványos `416 Range Not Satisfiable` választ ad, `Content-Range: bytes */<méret>` fejléccel – ez a HTTP/1.1 specifikáció (RFC 7233) által előírt viselkedés.

A teljes feltöltési, illetve streamelési folyamatot a 8.1., illetve 8.2. ábra mutatja be.

**8.1 ábra – feltöltés és aszinkron miniatűr-generálás** (forrás: [diagrams/feltoltes-folyamat.mmd](diagrams/feltoltes-folyamat.mmd))

```mermaid
sequenceDiagram
    participant K as Kliens
    participant N as Nginx
    participant G as ResourceAccessGuard
    participant F as FilesService
    participant S as StorageService (lemez)
    participant D as PostgreSQL
    participant M as MediaService (async)

    K->>N: POST /api/folders/:folderId/files (multipart, Bearer token)
    N->>G: proxy_pass
    G->>D: PermissionsService.hasFolderAccess(folderId, EDIT) — tulajdonos, közvetlen és örökölt jog
    alt nincs jogosultság
        G-->>K: 403 Forbidden
    else jogosultság megvan
        Note over N,F: Multer diskStorage a StorageService.tempDir-be írja a nyers bájtokat
        N->>F: FilesService.upload(user, folderId, multerFile)
        F->>S: buildKey() + adopt(tempPath, key) — atomi rename
        S-->>F: tényleges méret (bájt)
        F->>D: File.create({ name, folderId, storageKey, sizeBytes, mimeType })
        F->>M: generateThumbnailAsync() — fire-and-forget, nem várja meg
        F-->>K: 201 { id, name, mimeType, sizeBytes, thumbnailKey: null, ... }
        M->>S: sharp/ffmpeg a forrásfájlon
        M->>D: UPDATE "File" SET "thumbnailKey" (nyers SQL, az updatedAt nem változik)
    end
```

**8.2 ábra – média-streamelés range-requesttel** (forrás: [diagrams/media-stream-folyamat.mmd](diagrams/media-stream-folyamat.mmd))

```mermaid
sequenceDiagram
    participant K as Kliens (video- vagy audio-elem)
    participant N as Nginx
    participant G as ResourceAccessGuard
    participant C as MediaController
    participant S as StorageService

    K->>N: GET /api/media/:fileId/stream (Range: bytes=1000000-)
    N->>G: proxy_pass (proxy_buffering off)
    G->>G: PermissionsService.hasFileAccess(VIEW) — közvetlen vagy örökölt jog
    alt nincs jogosultság
        G-->>K: 403 Forbidden
    else jogosultság megvan
        C->>C: resolveStreamSource — az eredeti fájl, vagy a lejátszhatóvá alakított,<br/>illetve a kért hangsávra átcsomagolt változat (13. fejezet)
        C->>S: getSize(storageKey)
        C->>C: Range fejléc feldolgozása -> start/end
        alt nincs Range fejléc
            C->>S: createReadStream(storageKey)
            S-->>K: 200 OK, a teljes fájl
        else érvénytelen tartomány
            C-->>K: 416 Range Not Satisfiable
        else érvényes tartomány
            C->>S: createReadStream(storageKey, {start, end})
            S-->>K: 206 Partial Content + Content-Range (stream pipe-olva)
        end
    end
```

## 8.7 Docker-image hibaelhárítás – három, korábban rejtve maradt hiba

A modulok elkészülte után a teljes stacket valódi Docker-környezetben, végponttól végpontig leteszteltük (8.9). Ez három, a 6. fejezet óta rejtve maradt – mert korábban sosem futott végig ténylegesen az induló backend konténer – hibát tárt fel a build/futtatási láncban:

1. **`prisma.config.ts` hiányzott a runtime image-ből.** A [Dockerfile](../app/backend/Dockerfile) runtime-lépcsője csak a `dist/`, `generated/` és `prisma/` mappákat másolta át, a gyökérszintű `prisma.config.ts`-t nem – emiatt a `npx prisma migrate deploy` induláskor nem találta az adatbázis-kapcsolati URL-t. Javítás: a fájl explicit átmásolása a runtime rétegbe.
2. **`node dist/main.js` helytelen útvonal.** Mivel a Prisma által generált kliens (`generated/prisma/*.ts`) a `src/`-vel egy szinten, a projekt gyökerében található, és a backend forráskódja ezekből importál, a TypeScript fordító a két könyvtár közös szülőjét (a projekt gyökerét) tekinti fordítási gyökérnek – ezért a tényleges kimenet `dist/src/main.js`, nem `dist/main.js`. Javítás: a Dockerfile `CMD`-jének útvonala.
3. **ESM/CJS kliens-formátum ütközés.** A Prisma 7 `prisma-client` generátora – explicit `moduleFormat` nélkül – alapértelmezetten **ESM** kimenetet állít elő, míg a projekt (a `package.json`-ban nincs `"type": "module"`, a tsconfig `"nodenext"` módban fordít) CommonJS-t vár; ez futásidőben `ReferenceError: exports is not defined in ES module scope` hibát okozott a generált kliens betöltésekor. Javítás: `moduleFormat = "cjs"` explicit rögzítése a `schema.prisma` generátor blokkjában (lásd 8.7.1 lentebb), majd `prisma generate` újrafuttatása.

Mindhárom hiba közös tanulsága: a `docker compose build` sikere (a TypeScript-fordítás hibamentessége) **nem** garantálja, hogy a konténer ténylegesen el is indul – ezt csak a konténer tényleges elindításával és a logok ellenőrzésével lehet kideríteni, amit a 8.9 alfejezet ismertetett módon végeztünk el.

### 8.7.1 A javított `schema.prisma` generátor blokk

```prisma
generator client {
  provider     = "prisma-client"
  output       = "../generated/prisma"
  moduleFormat = "cjs"
}
```

### 8.7.2 A javított Dockerfile-részlet

```dockerfile
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
# A MediaModule videó-előnézeteihez (fluent-ffmpeg) szükséges natív ffmpeg/ffprobe bináris.
RUN apk add --no-cache ffmpeg
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/generated ./generated
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/prisma.config.ts ./prisma.config.ts
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/main.js"]
```

## 8.8 Új futásidejű függőségek

| Csomag | Szerep |
|---|---|
| `sharp` | Kép átméretezés/konverzió (`webp` miniatűrök) – libvips-alapú, natív bináris |
| `fluent-ffmpeg` | `ffmpeg`/`ffprobe` parancssori vezérlése videó-képkocka kinyeréséhez |
| `ffmpeg` (Alpine `apk` csomag) | A `fluent-ffmpeg` által futtatott natív bináris a runtime image-ben |

A `fluent-ffmpeg` csomag npm-en „no longer supported” figyelmeztetéssel szerepel – ennek ellenére ez maradt a legelterjedtebb, gyakorlatban jól bevált Node.js `ffmpeg`-vezérlő; a projekt hatókörében (egyetlen, egyszerű képkocka-kinyerési művelet) az API-felület stabil, a kockázat elfogadható.

## 8.9 Manuális végponti tesztelés

A modulok elkészülte után a teljes láncot manuálisan, a futó Docker-stacken (`docker compose up -d --build`) keresztül, valódi HTTP-kérésekkel ellenőriztük:

| Teszteset | Elvárt válasz | Eredmény |
|---|---|---|
| Regisztráció, mappa létrehozása, gyökér listázása | 201 / 201 / 200 | ✅ |
| Fájl feltöltése (valós JPEG) | 201, `thumbnailKey: null` a válaszban | ✅ |
| Miniatűr elkészülte után lekérdezve | `thumbnailKey` kitöltve, `GET /media/:id/thumbnail` → 200, `image/webp`, 320×240 | ✅ |
| Szándékosan hibás (nem valódi) kép feltöltése | Feltöltés sikeres marad, miniatűr-generálás naplózott hibával elmarad | ✅ |
| Fájl letöltése | 200, helyes `Content-Type`/`Content-Disposition` | ✅ |
| Részleges letöltés (`Range: bytes=0-10`) | 206, `Content-Range: bytes 0-10/<méret>` | ✅ |
| Fájl átnevezése | 200, frissített `name` | ✅ |
| Fájl, majd mappa törlése | 204, 204 | ✅ |
| Másik felhasználó mappájának megtekintése/feltöltés | 403 Forbidden | ✅ |
| Nemlétező mappa lekérdezése | 404 Not Found | ✅ |
| Hitelesítés nélküli kérés | 401 Unauthorized | ✅ |

Minden teszteset a várt eredményt adta, beleértve a szándékosan negatív eseteket (jogosultság hiánya, nem létező erőforrás, hiányzó hitelesítés, sérült médiafájl) is – ez nem csupán a „boldog utat” (happy path), hanem az NFR-3/NFR-4 által megkövetelt védelmi mechanizmusokat is közvetlenül igazolja.

## 8.10 Kiegészítés – teljes könyvtárat átfogó fájllistázás (Galéria, Filmek)

A frontend Galéria (`/gallery`) és Filmek (`/movies`) oldalai (9. fejezet, 9.12 alfejezet) mappától függetlenül, a felhasználó **teljes** könyvtárát átfogó nézetet igényelnek – ezt egyetlen új, mappafüggetlen végpont szolgálja ki:

```typescript
// FilesController
@Get('files')
listMine(@CurrentUser() user: AuthenticatedUser, @Query() query: ListFilesQueryDto) {
  return this.filesService.listMine(user, query);
}
```

A `FilesService.listMine()` ([files.service.ts](../app/backend/src/files/files.service.ts)) a `File` táblát közvetlenül, `ownerId` szerint szűrve, `mimeType`-előtag alapján (`image/`, `video/`, `audio/`) opcionálisan tovább szűrve, létrehozás szerint csökkenő sorrendben (legújabb elöl), lapozva (NFR-6) adja vissza:

```typescript
const where = {
  ownerId: user.userId,
  ...(query.type ? { mimeType: { startsWith: `${query.type}/` } } : {}),
};
```

**Tudatosan vállalt korlátozás.** A végpont kizárólag a hívó felhasználó **saját** (`ownerId`) fájljait listázza – a megosztott (mástól kapott, `PERMISSION`-bejegyzésen keresztül elérhető) fájlok jelenleg egyetlen felhasználói felületen sem böngészhetők (a megosztás maga is csak adatmodell- és jogosultság-ellenőrzési szinten készült el, ld. 7.7 alfejezet, „Megosztva velem” nézet nélkül). A Galéria/Filmek végpont ezt a már meglévő hatókör-korlátozást követi, nem vezet be újat.

Az útvonal-regisztráció sorrendje itt is számít: a paraméter nélküli `GET /files` a `GET /files/:id` elé került a kontrollerben – ugyanaz az ok, mint a `FoldersController` `root` útvonalánál (8.4 alfejezet).

## 8.11 Kiegészítés – több hangsáv és feliratok kezelése (profi videólejátszó)

A 9. fejezetben bemutatott, saját fejlesztésű videólejátszó (`VideoPlayer`) két olyan képességet igényel a backendtől, amit a natív böngésző-lejátszók önmagukban nem tesznek lehetővé: **hangsáv-váltást** és **feliratbetöltést**. Mindkettő a `MediaModule`-t bővíti.

### 8.11.1 Hangsáv-detektálás feltöltéskor

A `File` modell egy új, opcionális `audioTracks Json?` mezővel bővült (migráció: `20260728133310_add_audio_tracks`). Videó feltöltésekor (`FilesService.upload`) a `MediaService.detectAudioTracksAsync()` – a miniatűr-generáláshoz hasonlóan fire-and-forget módon – `ffprobe`-bal (a `fluent-ffmpeg` csomagon keresztül) lekérdezi a fájlban található hangsávokat, és `{ audioIndex, language, codec }[]` alakban elmenti:

```typescript
detectAudioTracksAsync(file: { id: string; storageKey: string }): void {
  this.detectAudioTracks(this.storage.toAbsolutePath(file.storageKey))
    .then((tracks) => this.prisma.file.update({ where: { id: file.id }, data: { audioTracks: tracks } }))
    .catch((err) => this.logger.warn(`Hangsáv-detektálás sikertelen (fileId=${file.id}): ${err.message}`));
}
```

Az `audioIndex` tudatosan **nem** a fájl globális stream-indexét tárolja, hanem a hangsávok közötti, 0-alapú sorszámot – ez felel meg az `ffmpeg` `-map 0:a:<n>` szintaxisának, amit a remux (8.11.2) használ.

> **Típusbiztonsági megjegyzés.** A `@types/fluent-ffmpeg` csomag `ffprobe` callback-jének deklarált `FfprobeData` típusa az `export =` névtér-exportálás módja miatt a TypeScript ESLint `no-unsafe-*` szabályai számára `any`-ként volt érzékelhető. A tényleges hibalehetőség elkerülése végett a szükséges mezőket (`codec_type`, `codec_name`, `tags.language`) egy saját, szűkített helyi típus (`ProbedMediaData`) írja le a harmadik féltől származó, bizonytalan típusfeloldás helyett.

### 8.11.2 Hangsáv-váltás – szerveroldali remux gyorsítótárral

A böngészők natívan **nem** biztosítanak felületet egy már betöltött, több hangsávos videófájl hangsávjai közötti váltáshoz – ez az egyetlen olyan képesség a lejátszóban, ami valódi szerveroldali feldolgozást igényel. A `MediaController.stream()` végpont ezért egy `?audioTrack=<n>` query-paramétert fogad, amelyet a `MediaService.resolveStreamSource()` dolgoz fel:

```typescript
async resolveStreamSource(file: StreamableVideoFile, audioIndex?: number): Promise<string> {
  if (audioIndex === undefined || audioIndex === 0 || !file.mimeType.startsWith('video/')) {
    return file.storageKey; // alapértelmezés: az eredeti fájl (minden hangsávval)
  }
  const variantKey = audioVariantKey(file.id, audioIndex);
  if (await this.storage.exists(variantKey)) {
    return variantKey; // már legyártott, gyorsítótárazott variáns
  }
  // Első kérés: ffmpeg remux — ÚJRAKÓDOLÁS NÉLKÜL (`-c copy`), csak a konténer-sávok
  // átpakolása, ezért lényegesen gyorsabb, mint egy teljes transzkódolás.
  ffmpeg(sourcePath).outputOptions(['-map 0:v:0', `-map 0:a:${audioIndex}`, '-c copy']).save(tempPath);
  await this.storage.adopt(tempPath, variantKey);
  return variantKey;
}
```

Három tervezési döntés emelendő ki:

1. **`-c copy` (stream-másolás), nem újrakódolás.** Mivel a kért hangsáv már a kívánt kodekben létezik a forrásfájlban, elegendő a konténerszintű csomagolást (muxolást) újrapakolni – ez nagyságrendekkel gyorsabb és kevesebb CPU-t igényel, mint egy teljes újrakódolás, és minőségvesztés sincs.
2. **Lemezes gyorsítótárazás, nem élő (pipe-olt) folyamat.** Egy élő `ffmpeg` folyamat kimenetét közvetlenül a HTTP-válaszba streamelni megakadályozná a HTTP range-requestek (NFR-5) kiszolgálását, mivel egy pipe-olt folyamat nem tud „visszatekerni”. A `resolveStreamSource` ezért **először egy teljes, valódi fájlt állít elő a lemezen** (a meglévő `StorageService.adopt()` atomi rename-jével, ugyanúgy, mint a feltöltésnél, 8.2 alfejezet), és csak utána szolgálja ki azt a meglévő, már bizonyított range-request logikával (8.6 alfejezet) – a tekerés (seek) ezáltal a hangsáv-váltás után is változatlanul működik.
3. **Takarítás.** Mivel ezek a gyorsítótárazott variánsok nem szerepelnek a `File` adatbázis-rekordban, a `FilesService.remove()` és a `FoldersService.remove()` (rekurzív mappatörlés) explicit módon, a `File.audioTracks` hossza alapján számítja ki és törli a hozzájuk tartozó variáns-kulcsokat (`variants/<fileId>-a<n>.mp4`), nehogy árván maradjanak a lemezen egy fájl törlése után. A lomtár (12. fejezet) bevezetése óta ezt a végleges törlés végzi. A dolgozat ellenőrzésekor a futó rendszeren közvetlen API-hívásokkal is igazoltuk: a lomtárba helyezett videó gyorsítótárazott változata megmarad (a fájl visszaállítható), a végleges törlés után viszont eltűnik a lemezről.

### 8.11.3 Feliratok – fájlnév-konvenció alapú párosítás és SRT→VTT konverzió

A rendszer nem vezetett be külön adatbázis-kapcsolatot „videó ↔ felirat” reláció tárolására – ehelyett, más otthoni médiaszerverekhez (Plex, Jellyfin) hasonlóan, **fájlnév-konvenció** alapján párosítja őket: egy videóhoz tartozó feliratnak ugyanabban a mappában, azonos alapnévvel (kiterjesztés nélkül) kell kezdődnie, `.srt` vagy `.vtt` kiterjesztéssel (pl. `film.mp4` + `film.srt`, vagy nyelvjelöléssel `film.en.srt`):

```typescript
async findSubtitleTracks(video: SubtitleSiblingLookup): Promise<SubtitleTrackInfo[]> {
  const candidates = await this.prisma.file.findMany({
    where: {
      folderId: video.folderId, ownerId: video.ownerId, id: { not: video.id },
      OR: [{ name: { endsWith: '.srt', mode: 'insensitive' } }, { name: { endsWith: '.vtt', mode: 'insensitive' } }],
    },
  });
  return candidates.filter((c) => this.stripExtension(c.name).toLowerCase().startsWith(baseName)) /* ... */;
}
```

A párosítás tudatosan **kiterjesztés alapú**, nem MIME-típus alapú: a böngészők a `.srt` fájlokhoz feltöltéskor megbízhatatlan, gyakran `application/octet-stream` Content-Type-ot rendelnek, míg a fájlnév kiterjesztése determinisztikus.

Mivel a natív HTML5 `<track kind="subtitles">` elem kizárólag **WebVTT** formátumot fogad el, az SRT fájlokat a `GET /media/:fileId/subtitle` végpont futásidőben, egyetlen reguláris kifejezéssel alakítja át ([srt-to-vtt.ts](../app/backend/src/media/srt-to-vtt.ts)):

```typescript
export function srtToVtt(srtContent: string): string {
  const normalized = srtContent.replace(/\r\n/g, '\n').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${normalized}`;
}
```

A két formátum időbélyeg-szintaxisa kizárólag a tizedesjelben (vessző vs. pont) tér el, a szerkezet (sorszámozás, `-->` nyíl) azonos – ez teszi lehetővé, hogy külön parser-könyvtár nélkül, egyetlen cserével elvégezhető legyen az átalakítás.

## 8.12 Következő lépés

A 9. fejezet a frontendet építi a most elkészült API-ra: fájlböngésző (rács-/listanézet, FR-18), feltöltési folyamatjelzés (FR-19), galérianézet képekhez (FR-14), illetve video-/audio-lejátszó a `MediaModule` streamelési végpontjára támaszkodva (FR-13).
