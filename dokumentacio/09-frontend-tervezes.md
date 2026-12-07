# 9. Frontend tervezése és megvalósítása

## 9.1 Áttekintés és lefedett követelmények

A fejezet a Next.js frontend tényleges megvalósítását dokumentálja, amely a 7–8. fejezetben elkészült backend API-ra épül. A frontend teljes egészében kliensoldali (Client Component-alapú) interaktív alkalmazásként készült – ennek indoklása a 9.2 alfejezetben.

| Azon. | Követelmény | Megvalósítja |
|---|---|---|
| FR-13 | Videó-/hangfájlok böngészőbeli, range-request alapú lejátszása | `FileViewerModal` – `<video>`/`<audio>` a `MediaModule` stream végpontjára mutatva |
| FR-14 | Kép típusú fájlok galérianézete (nagyítás) | `FileViewerModal` – teljes képernyős képnézet |
| FR-17 | Reszponzív felület asztali és mobil böngészőben | Tailwind CSS, reszponzív rács (`grid-cols-3` → `lg:grid-cols-8`) |
| FR-18 | Fájlböngésző rács- és listanézetben | `FolderBrowser` – `viewMode` kapcsoló |
| FR-19 | Valós idejű feltöltési folyamatjelzés | `ApiClient.uploadFile` – `XMLHttpRequest.upload.onprogress` |
| FR-7 | Admin felhasználókezelés felülete | `app/admin/page.tsx` |
| FR-1–FR-3 | Regisztráció, bejelentkezés, JWT-munkamenet kliensoldali kezelése | `ApiClient`, `AuthProvider` |

FR-20 (sötét/világos téma) a projekt-scaffold óta meglévő, Tailwind alapértelmezett `prefers-color-scheme`-alapú `dark:` variánsain keresztül már eleve érvényesül minden új komponensben (lásd `globals.css`, 6. fejezet) – külön kapcsoló (kézi témaváltás) nem készült, mivel ez „Could” prioritású, és a rendszer-szintű beállítás automatikus követése a home-szerver kontextusban elégséges.

## 9.2 Technológiai megjegyzés – Next.js 16 és a projekt saját figyelmeztetése

A `frontend/AGENTS.md` explicit figyelmeztetést tartalmaz: *„This is NOT the Next.js you know. […] Read the relevant guide in `node_modules/next/dist/docs/` before writing any code.”* Ez indokolt: a Next.js 16 (16.2.12) számos, a korábbi verziókhoz (13–15) képest lényegi változást hozott, amelyek közül a frontend implementációja szempontjából a legfontosabbak:

- A `page.js`/`layout.js` `params`/`searchParams` propjai **Promise**-ok (nem szinkron objektumok) – Client Component oldalaknál React `use()` hookjával kell feloldani (lásd 9.5, `folders/[id]/page.tsx`).
- A `next lint` parancs megszűnt – a `package.json` már eleve közvetlen `eslint`-et futtat (6. fejezet scaffoldja).
- Turbopack az alapértelmezett build-eszköz (`next build`/`next dev`), webpack-specifikus konfiguráció nélkül.

A dokumentáció ellenőrzése (`node_modules/next/dist/docs/01-app/`) minden, a fejezetben bemutatott mintát megelőzött – konkrétan a `page.md` és `use-client.md` fájlokat, mielőtt az async `params`-ot vagy a Context Provider-mintát alkalmaztuk volna.

## 9.3 API-kliens és munkamenet-kezelés

A `ApiClient` ([api-client.ts](../app/frontend/src/lib/api-client.ts)) egyetlen ponton fogja össze a backenddel folytatott kommunikációt:

- Az **access tokent memóriában** tartja (nem `localStorage`-ban), így az nem marad meg a böngésző tárhelyén, és az oldal bezárásával elvész.
- A **refresh tokent `localStorage`-ban** perzisztálja, hogy egy oldal-újratöltés ne kényszerítsen új bejelentkezést. Ez tudatos kompromisszum: egy esetleges XSS-sebezhetőség esetén a `localStorage` tartalma JavaScriptből kiolvasható, ezért az OWASP HTML5 Security Cheat Sheet nem javasolja munkamenet-azonosítók ott tárolását. Biztonságosabb megoldás egy `HttpOnly` süti lenne (17.4).
- `request<T>()` minden hívásnál automatikusan `Authorization: Bearer` fejlécet ad hozzá, és `401` válasz esetén **egyszer** megpróbálja frissíteni a tokent (7.3 fejezet: refresh token rotáció), majd megismétli az eredeti kérést:

```typescript
async request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res = await this.rawFetch(path, init);
  if (res.status === 401 && this.refreshToken) {
    const refreshed = await this.refresh();
    if (refreshed) {
      res = await this.rawFetch(path, init);
    }
  }
  return this.parse<T>(res);
}
```

A `refresh()` egy `refreshInFlight` promise-ban deduplikálja az egyidejű frissítési kísérleteket – ha egyszerre több kérés is 401-et kap (pl. a mappalista és a fájllista párhuzamos lekérdezése), csak **egy** `/auth/refresh` hívás történik, a többi ugyanarra a folyamatban lévő promise-ra várakozik.

## 9.4 Autentikáció (`AuthProvider` / `AuthGuard`)

A `AuthProvider` ([auth-context.tsx](../app/frontend/src/lib/auth-context.tsx)) a gyökér-layoutban ([layout.tsx](../app/frontend/src/app/layout.tsx)) csomagolja be a teljes alkalmazást – ez a Next.js hivatalos, dokumentált mintája Context Provider bekötésére Server Component layout és Client Component oldalak között (lásd 9.2). Betöltéskor (`useEffect`) megpróbálja visszaállítani a munkamenetet a mentett refresh token alapján, mielőtt bármilyen védett tartalom megjelenne – ezt a folyamatot a 9.1 ábra mutatja be.

**9.1 ábra – kliensoldali munkamenet-visszaállítás** (forrás: [diagrams/frontend-munkamenet-folyamat.mmd](diagrams/frontend-munkamenet-folyamat.mmd))

```mermaid
sequenceDiagram
    participant B as Böngésző (localStorage)
    participant AP as AuthProvider
    participant AG as AuthGuard
    participant API as ApiClient
    participant S as Backend (/api)

    Note over AP: Oldalbetöltés — a komponensfa első renderelése
    AP->>AP: useState: user=null, isLoading=true
    AG->>AG: isLoading=true -> "Betöltés…" jelenik meg

    AP->>API: useEffect: tryRestoreSession()
    API->>B: localStorage.getItem(refreshToken)
    alt nincs mentett refresh token
        API-->>AP: false
        AP->>AP: setIsLoading(false)
        AG->>AG: !user -> router.replace('/login')
    else van mentett refresh token
        API->>S: POST /auth/refresh {refreshToken}
        alt érvényes
            S-->>API: 200 {accessToken, refreshToken}
            API->>B: localStorage.setItem(új refreshToken)
            API-->>AP: true
            AP->>S: GET /users/me (Bearer accessToken)
            S-->>AP: 200 UserProfile
            AP->>AP: setUser(profile), setIsLoading(false)
            AG->>AG: user!=null -> a védett tartalom megjelenik
        else lejárt/visszavont
            S-->>API: 401
            API->>B: localStorage.removeItem(refreshToken)
            API-->>AP: false
            AP->>AP: setIsLoading(false)
            AG->>AG: !user -> router.replace('/login')
        end
    end
```

Az `AuthGuard` ([AuthGuard.tsx](../app/frontend/src/components/AuthGuard.tsx)) minden védett oldalt (`/`, `/folders/[id]`, `/admin`) becsomagol: amíg `isLoading` igaz, töltő állapotot mutat (elkerülve, hogy egy hitelesítés nélküli felhasználó akár egy pillanatra is lássa a védett tartalmat), utána pedig hitelesítés hiányában a `/login`-ra irányít.

## 9.5 Mappaböngésző (`FolderBrowser`)

A `FolderBrowser` ([FolderBrowser.tsx](../app/frontend/src/components/FolderBrowser.tsx)) egyetlen, `folderId` proppal paraméterezett komponens, amelyet mind a gyökér (`app/page.tsx`, `folderId={null}`), mind egy adott mappa (`app/folders/[id]/page.tsx`) újrahasznosít:

```tsx
// app/folders/[id]/page.tsx
"use client";
import { use } from "react";

export default function FolderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGuard>
      <FolderBrowser folderId={id} />
    </AuthGuard>
  );
}
```

Ez a minta a Next.js 16 async `params` Client Component-beli feloldására a hivatalos dokumentáció szerinti `use()` hookot alkalmazza (9.2 alfejezet).

**Morzsamenü (breadcrumb).** A backend nem biztosít külön „ősök” végpontot, ezért a kliens a `parentId` láncot a gyökérig visszafelé, ismételt `GET /folders/:id` hívásokkal építi fel (`loadBreadcrumb`) – home-szerver méretskálán (jellemzően sekély mappamélység) ez elhanyagolható többletköltség, és nem igényel új backend-végpontot.

**Lapozás – „Több betöltése”.** A backend NFR-6-nak megfelelően lapozva szolgálja ki a mappa tartalmát (8. fejezet). A kliens ahelyett, hogy egy teljes, számozott lapozó UI-t építene a mappák és fájlok két, egymástól független lapozásához, egy egyszerűbb, inkrementális „Több betöltése” gombot alkalmaz, amely a következő oldalt hozzáfűzi a már betöltött listához – ez a home-szerver tipikus adatmennyisége mellett (legfeljebb néhány száz elem) egyszerűbb és a felhasználó számára is jobban követhető, mint egy teljes lapozó.

**Feltöltés – valós idejű folyamatjelzés (FR-19).** Mivel a natív `fetch` API nem biztosít feltöltési folyamat-eseményt, a `ApiClient.uploadFile()` ([api-client.ts](../app/frontend/src/lib/api-client.ts)) tudatosan `XMLHttpRequest`-et használ a `fetch` helyett:

```typescript
xhr.upload.onprogress = (event) => {
  if (event.lengthComputable) {
    onProgress(Math.round((event.loaded / event.total) * 100));
  }
};
```

**Drag & drop és fájlválasztó.** A `FolderBrowser` a konténerére `onDragOver`/`onDrop` eseménykezelőket köt, illetve egy rejtett `<input type="file" multiple>` elemet is biztosít (a `Feltöltés` gombra kattintva), hogy a funkció billentyűzet-/érintőképernyő-alapú eléréssel is használható legyen (FR-17: reszponzivitás nem csak a megjelenésre, hanem az interakciós módokra is vonatkozik).

## 9.6 Autentikált médiatartalom – `<img>`/`<video>` és az `Authorization` fejléc problémája

A HTML `<img>`, `<video>` és `<audio>` elemek, illetve egy egyszerű letöltési `<a href>` link natívan **nem** képesek egyéni `Authorization` fejlécet küldeni a kérésükkel – a böngésző ezen elemek `src`/`href` attribútumához tartozó kéréseket a JavaScript-kód beavatkozása nélkül, saját maga indítja. Mivel a `MediaModule` streamelési/miniatűr-végpontjai és a fájlletöltés (8. fejezet) a `JwtAuthGuard`-on keresztül hitelesítést igényelnek, ez összeegyeztethetetlen lenne egy tisztán `Authorization`-fejlécre épülő védelemmel.

**Megoldás – access token query-paraméterben.** A `JwtStrategy` ([jwt.strategy.ts](../app/backend/src/auth/strategies/jwt.strategy.ts)) kiegészült egy második kinyerési móddal:

```typescript
jwtFromRequest: ExtractJwt.fromExtractors([
  ExtractJwt.fromAuthHeaderAsBearerToken(),
  extractFromQuery, // ?access_token=... — csak az Authorization fejléc hiányában
]),
```

A kliens ehhez a `ApiClient.buildMediaUrl()` segédfüggvényt használja minden média-URL előállításához:

```typescript
buildMediaUrl(path: string): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${API_BASE}${path}${separator}access_token=${encodeURIComponent(this.accessToken ?? "")}`;
}
```

**Tudatosan vállalt kockázat.** A query-string-ben megjelenő token elméletileg megjelenhet szerver-naplókban, böngésző-előzményekben. Ezt két tényező mérsékli: (1) kizárólag a **rövid élettartamú (15 perc) access token** kerül ide, sosem a refresh token; (2) ez egy széles körben alkalmazott, elfogadott minta autentikált média-URL-ekhez (pl. lejátszó beágyazásoknál), amikor a natív HTML média-elemek stream-elési/seek-elési képességét (range-requestek, FR-13/NFR-5) meg szeretnénk tartani – az alternatíva (a teljes fájl `fetch`-elése Blob-ként, `Authorization` fejléccel) lehetetlenné tenné a böngésző natív, részleges letöltésen alapuló videó-tekerését.

A `FileViewerModal` ([FileViewerModal.tsx](../app/frontend/src/components/FileViewerModal.tsx)) ennek megfelelően háromféle URL-t különböztet meg:

| Cél | Végpont | Content-Disposition |
|---|---|---|
| Rács-nézet miniatűrje | `GET /media/:id/thumbnail` | nincs (inline megjelenítésre szánt) |
| Teljes képernyős kép / videó / audio lejátszás | `GET /media/:id/stream` | nincs (inline, range-request támogatással) |
| Explicit „Letöltés” gomb | `GET /files/:id/download` | `attachment` (kényszerített mentés) |

## 9.7 `BigInt` sorosítás a kliens oldalán

A 8.5 alfejezetben leírt `sizeBytes: string` szerializációs döntés (a `BigInt` JSON-inkompatibilitása miatt) a frontend `FileSummary` típusában is `string`-ként jelenik meg ([types.ts](../app/frontend/src/lib/types.ts)); a megjelenítéshez a `formatBytes()` segédfüggvény `Number()`-ré alakítja (elfogadható, mivel csak a *megjelenítéshez* szükséges, nem az adatintegritáshoz – az API-kérésekben a string forma marad érvényben).

## 9.8 Admin felhasználókezelés (FR-7)

Az `app/admin/page.tsx` a `UsersModule` admin végpontjaira épül (7.6 alfejezet): felhasználók listázása, szerepkör-módosítás, ki-/bekapcsolás. A felület tiltja a saját fiók módosítását (`disabled={u.id === currentUser.id}`) – ez a böngészőoldali kényelmi védelem kiegészíti (de nem helyettesíti) a szerveroldali `RolesGuard`-ot, amely ettől függetlenül minden kérésnél újra ellenőrzi a jogosultságot.

## 9.9 Hibaelhárítás – fejlesztés közben feltárt hibák

A frontend tényleges böngészőben történő leteszteléséhez (9.10 alfejezet) vezető úton három, egymástól független hiba került elő és javításra:

1. **Elmaradt szerkesztés a gyökér-layoutban.** Egy korábbi szerkesztési kísérlet (`layout.tsx`) hibával elakadt („a fájlt előbb be kell olvasni”), majd – a 9.2 alfejezetben leírt AGENTS.md-figyelmeztetés miatt a Next.js dokumentáció ellenőrzésére térve – a javítás elmaradt: a régi, `AuthProvider` nélküli `layout.tsx` maradt érvényben. Ennek tünete minden oldalon `500`-as hiba volt („useAuth csak AuthProvider-en belül használható”), és csak a hibaüzenet **minden** oldalon (nem csak egyen) való reprodukálásával derült ki, hogy nem egy Next.js-specifikus, hanem egy egyszerű, elmaradt fájlmentési hiba az ok. Tanulság: ha egy hiba az elvárt működéssel homlokegyenest ellentétes, és a minta egyébként a keretrendszer saját dokumentációjával megegyezik, érdemes előbb a *tényleges* fájltartalmat ellenőrizni, mielőtt keretrendszer-szintű inkompatibilitást feltételeznénk.
2. **Miniatűr-frissítés időzítése.** A böngészős teszt (9.10) elsőre nem találta meg a feltöltött kép miniatűrjét: a `MediaModule` aszinkron (fire-and-forget, 8.6 alfejezet) módon generálja azt, a kliens viszont a feltöltés HTTP-válasza után csak **egyszer** frissítette a listát – pontosan akkor, amikor a `thumbnailKey` még `null` volt. Javítás: egy második, 3 másodperces késleltetéssel ütemezett frissítés (`FolderBrowser.tsx`, `handleFileList`).
3. **Áttetsző modal-háttér.** A `FileViewerModal` kezdeti háttere `bg-black/90` volt; a böngésző-screenshot alapján ez a fejléc szövegének halvány áttűnését okozta a 90%-os (nem teljesen fedő) feketén keresztül. Javítás: teljesen fedő (`bg-black`) háttér.

Mindhárom hiba közös tanulsága – hasonlóan a 8.7 alfejezethez –, hogy a tényleges böngészőben történő, vizuális ellenőrzés (nem csak a `tsc`/`eslint`/`next build` sikeressége) tárt fel olyan hibákat, amelyek statikus ellenőrzéssel nem lettek volna észlelhetők.

## 9.10 Böngészős tesztelés

A frontendet Playwright-tal vezérelt, valódi (headless) Chromium böngészőben, a teljes Docker-stacken keresztül teszteltük végig:

| Teszteset | Eredmény |
|---|---|
| Regisztráció → átirányítás a kezdőlapra | ✅ |
| Mappa létrehozása | ✅ |
| Mappába lépés, fájl feltöltése | ✅ |
| Miniatűr megjelenése a rácsnézetben | ✅ (a 9.9/2. javítás után) |
| Fájlra kattintva a teljes képernyős nézegető megnyílik, a kép megjelenik | ✅ |
| Fájl átnevezése | ✅ |
| Fájl törlése | ✅ |
| Mappa törlése | ✅ |
| Böngésző-konzol hibák | nincs egy sem a teljes forgatókönyv alatt |

## 9.11 Galéria és Filmek – teljes könyvtárat átfogó böngészés

A mappastruktúrán belüli böngészés (9.5 alfejezet) mellett két, mappától független oldal is készült, a 8.10 alfejezetben bemutatott `GET /files?type=...` végpontra építve:

- **`/gallery`** – a felhasználó összes fényképe egy helyen, kompakt rácsnézetben (Google Photos-szerű élmény).
- **`/movies`** – a felhasználó összes videója Netflix-szerű, borítókép-jellegű („poszter”) kártyákon, a fájlnévvel és mérettel a kártya alján, sötét színátmenetes felirat-sávval.

Mindkét oldal ugyanazt a megosztott `MediaLibraryGrid` komponenst ([MediaLibraryGrid.tsx](../app/frontend/src/components/MediaLibraryGrid.tsx)) használja, egy `tileVariant` („photo” | „poster”) és `type` („image” | „video”) propon keresztül paraméterezve – ez elkerüli a két, valójában azonos adatbetöltési/lapozási logikát megvalósító oldal duplikálását, miközben a vizuális megjelenés (kompakt fotórács vs. nagyobb poszterkártyák) teljesen eltérhet:

```tsx
// app/gallery/page.tsx
<MediaLibraryGrid type="image" title="Galéria" tileVariant="photo" ... />

// app/movies/page.tsx
<MediaLibraryGrid type="video" title="Filmek" tileVariant="poster" ... />
```

> **Megjegyzés (10. fejezet):** a `poster` változat és vele a `tileVariant` prop a médiakönyvtár bevezetésével kivezetésre került. A `/movies` és a `/series` oldalt ma a `MediaLibraryBrowser` szolgálja ki, a `MediaLibraryGrid` pedig kizárólag a Galériát (10.7 alfejezet).

**Tudatos hatókör-korlátozás.** A Galéria/Filmek nézet – a 8.10 alfejezetben leírtaknak megfelelően – kizárólag a saját fájlokat listázza; a rács/borítókép nem kínál mappa-, átnevezési vagy törlési műveleteket (ezek a mappastruktúrán belüli böngészőben, a fájl tényleges helyén érhetők el) – ez tudatosan egyszerűsített, „böngésző/lejátszó” jellegű nézet, nem a teljes fájlkezelés duplikálása.

## 9.12 Lapozás és nagyítás a fájlnézegetőben (FR-14)

A `FileViewerModal` ([FileViewerModal.tsx](../app/frontend/src/components/FileViewerModal.tsx)) az eredeti (7.10-ben leírt) egyszerű nézegetőhöz képest két képességgel bővült, mindkettő az FR-14 („nagyítás, lapozás”) közvetlen megvalósítása:

- **Lapozás** – a hívó (`FolderBrowser`, `MediaLibraryGrid`) egy opcionális `onNavigate`/`hasPrev`/`hasNext` prop-hármast ad át, amely a *hívó saját listájában* (mappa tartalma, illetve a teljes Galéria/Filmek lista) lévő szomszédos elemekre lapoz. Ez a komponensen belül nem ismeri a „teljes listát” – kizárólag a kapott jelzésekre (van-e előző/következő) és egy callback-re támaszkodik, ami a modal-t újrahasznosíthatóvá teszi bármilyen fájllista fölött. Balra/jobbra nyíl billentyűkkel is vezérelhető (`window.addEventListener('keydown', ...)`), `Escape` pedig bezárja a nézegetőt.
- **Nagyítás** – kép típusú fájloknál egy nagyító gomb (illetve magára a képre kattintás) a „teljes képernyőbe illesztett” (`object-contain`) és a „természetes méretű, görgethető” (`overflow-auto`) nézet között vált.

**Egy React-mintázat, amit érdemes megjegyezni – helyi állapot visszaállítása prop-váltáskor.** A nagyítás (`zoomed`) állapotának lapozáskor (fájlváltáskor) vissza kellene állnia. Az első, kézenfekvőnek tűnő megoldás – egy `useEffect(() => setZoomed(false), [file.id])` – az ESLint `react-hooks/set-state-in-effect` szabálya szerint kerülendő minta (React hivatalos ajánlása: *„You Might Not Need An Effect”*). A tényleges, egyszerűbb és effektus nélküli megoldás: a hívó oldalak `key={file.id}`-t adnak a `<FileViewerModal>`-nak, ami fájlváltáskor **teljes újramontírozást** (és ezzel minden helyi állapot – köztük a nagyítás – visszaállítását) kényszerít ki, React beépített mechanizmusán keresztül:

```tsx
<FileViewerModal key={files[viewerIndex].id} file={files[viewerIndex]} ... />
```

## 9.13 Böngészős tesztelés – Galéria és Filmek

A 9.10 alfejezetben leírt Playwright-forgatókönyv kiegészült a Galéria/Filmek funkciók ellenőrzésével: egy mappába két kép és egy (`ffmpeg`-gel generált, valódi H.264) videó feltöltése, majd a Galéria/Filmek oldalak megnyitása.

| Teszteset | Eredmény |
|---|---|
| Mindkét feltöltött kép megjelenik a `/gallery` rácsban | ✅ |
| Képre kattintva a nézegető megnyílik, „következő” lapozás a másik képre visz | ✅ |
| Nagyítás gomb – kép természetes méretűre vált | ✅ |
| A feltöltött videó megjelenik a `/movies` poszter-rácsban, borítóképpel | ✅ |
| Videóra kattintva a lejátszó megnyílik és automatikusan elindul | ✅ |
| Böngésző-konzol hibák | nincs egy sem |

## 9.14 Egyedi videólejátszó – hangsáv-váltás és feliratok (FR-13 kiegészítés)

A legtöbb böngésző natív `<video controls>` vezérlői nem biztosítanak felületet több beágyazott hangsáv közötti váltáshoz. Emiatt a `FileViewerModal` videó ágán a natív vezérlőket egy saját fejlesztésű `VideoPlayer` komponens ([VideoPlayer.tsx](../app/frontend/src/components/VideoPlayer.tsx)) váltotta fel – ez a `controls={false}` natív `<video>` elemet egy teljesen egyedi vezérlősávval látja el, a 8.11 alfejezetben bemutatott backend-végpontokra (`/tracks`, `/subtitle`, `/stream?audioTrack=`) építve.

**Felépítés:**

- Lejátszás/szünet, hangerő (csúszka + némítás), idő-kijelzés, egy **beállítások** fogaskerék-menü (sebesség, hangsáv, felirat – egyetlen konszolidált menübe rendezve, a YouTube/Netflix-mintát követve, nem külön gombokra szórva), teljes képernyő gomb.
- Egyedi, sávozott (lejátszott/pufferelt/hátralévő szakaszt külön színnel jelző) seek-csúszka, `linear-gradient`-tel számolt háttérrel.
- Vezérlők automatikus elrejtése inaktivitás után (`CONTROLS_HIDE_DELAY_MS`), egérmozgásra újra megjelenve – moziszerű, „tiszta” nézetet biztosítva lejátszás közben.

**Hangsáv-váltás a kliens oldalán.** Mivel egy `<video>` elem `src`-jének cseréje új médiaerőforrás-betöltést jelent, a váltás előtt a lejátszási pozíciót és állapotot meg kell őrizni, majd a betöltés után vissza kell állítani:

```typescript
const handleAudioTrackChange = useCallback((audioIndex: number) => {
  const video = videoRef.current;
  const resumeTime = video.currentTime;
  const wasPlaying = !video.paused;
  setActiveAudioIndex(audioIndex); // -> streamUrl megváltozik (?audioTrack=<n>)
  const resume = () => {
    video.currentTime = resumeTime;
    if (wasPlaying) void video.play();
    video.removeEventListener('loadedmetadata', resume);
  };
  video.addEventListener('loadedmetadata', resume);
}, []);
```

**Feliratkezelés.** A `tracks.subtitles` lista minden eleméhez egy `<track kind="subtitles">` gyermek tartozik (a `MediaController.subtitle` végpontra mutatva); a felirat be-/kikapcsolása és sávválasztása a natív `TextTrack.mode` („showing”/„disabled”) közvetlen JavaScript-vezérlésével történik, a beállítás-menüben megjelenő kijelölés szinkronban tartásával – ez tudatosan **nem** a böngésző saját (Chrome-ban egyébként meglévő) CC-gombjára támaszkodik, mert az vizuálisan nem illeszkedne az egyedi vezérlősávhoz.

**Billentyűzet-ütközés elkerülése.** A `FileViewerModal` a Galéria/Filmek közötti lapozáshoz (9.12 alfejezet) a ←/→ nyilakat figyeli. Mivel a lejátszó saját seek-csúszkája (egy `<input type="range">`) fókuszban lévő állapotban szintén reagál a nyíl billentyűkre, a két viselkedés ütközne – ezért a `FileViewerModal` videó lejátszásakor a nyilas billentyűket **nem** használja lapozásra (a nyilas gombokkal a lapozás továbbra is elérhető, csak kattintással, nem billentyűzettel).

## 9.15 Netflix-szerű „Filmek” oldal

> **Megjegyzés:** az alábbi leírás a Filmek oldal első változatát rögzíti. A mindig sötét megjelenés megmaradt, és a `/series` oldalra is kiterjedt; a `MediaLibraryGrid`-alapú megvalósítást azonban a 10. fejezetben bemutatott médiakönyvtár váltotta fel.

A `/movies` oldal a `MediaLibraryGrid`-en belül `tileVariant="poster"` esetén szándékosan **mindig sötét** témát használ, függetlenül a rendszer világos/sötét beállításától (`bg-zinc-950 text-zinc-50`) – ez tudatos eltérés az alkalmazás többi részének `prefers-color-scheme`-követő viselkedésétől (6. fejezet), mert a moziszerű böngészési élmény (Netflix, Disney+ stb.) elvárt, felismerhető jellemzője az állandó sötét felület. Az `AppHeader` is ehhez igazodik: `usePathname()`-nel érzékeli a `/movies` útvonalat, és ezen az egy oldalon felülírja a normál világos/sötét stílusait, hogy ne törjön meg egy világos fejléc + fekete tartalom kombinációval.

A design elemei:

- **Kiemelt („hero”) sáv** a legutóbb feltöltött videóval: teljes szélességű, elmosódó borítókép-háttér, sötét színátmenet, cím és egy „Lejátszás” gomb – közvetlenül megnyitja a nézegetőt a kiemelt elemen.
- **Poszter-rács** a többi videóhoz: `aspect-[2/3]` (mozi-poszter arány) kártyák, `hover:scale-105` nagyítással és egy középre helyezett lejátszás-ikon-overlay-jel, amely csak hover/érintésre válik láthatóvá – ez a „keresgélés közbeni” felfedezés-élményt erősíti, a tartalom-listázás helyett.

## 9.16 Böngészős tesztelés – hangsáv-váltás és feliratok

A 9.13 alfejezetben leírt forgatókönyv kiegészült egy valódi, **két hangsávos** (magyar/angol nyelvcímkével ellátott, `ffmpeg`-gel generált) teszt-videóval és egy hozzá tartozó `.srt` felirattal:

| Teszteset | Eredmény |
|---|---|
| A Filmek oldal kiemelt sávja a legutóbb feltöltött videót mutatja, „Lejátszás” gombbal | ✅ |
| A beállítás-menü helyesen listázza mindkét hangsávot (HUN, ENG) és a feliratot | ✅ |
| Hangsáv-váltás (HUN → ENG) a lejátszási pozíció megtartásával, hiba nélkül lefut | ✅ |
| Felirat bekapcsolása után a megfelelő szöveg jelenik meg a videón, a helyes időzítéssel | ✅ |
| Teljes képernyős mód működik, a vezérlők és a felirat is helyesen jelennek meg benne | ✅ |
| Böngésző-konzol hibák | nincs egy sem |

Ezt megelőzően a backend oldali hangsáv-váltást és felirat-konverziót közvetlen `curl`/`ffprobe`-alapú teszttel is igazoltuk (8.11 alfejezet): a `?audioTrack=1` kérés ténylegesen csak az angol hangsávot tartalmazó fájlt adja vissza, a HTTP range-request (tekerés) pedig a gyorsítótárazott variánson is helyesen működik.

## 9.17 Következő lépés

Az itt bemutatott felület vizuális megjelenését, a fájlműveletek elérhetőségét és a médianézegetőt a 11. fejezet újratervezi; az adatbetöltési és munkamenet-kezelési megoldások (9.3–9.5 alfejezet) változatlanok maradtak.

A Filmek oldal használata során kiderült, hogy a fájlnév és a videóból generált képkocka önmagában nem ad valódi moziszerű böngészési élményt. Ebből új követelménycsoport született (FR-21–FR-26, 3. fejezet), amelynek megvalósítását – a mappa fölé épülő médiakönyvtárat, a külső metaadat-integrációt és a sorozatok kezelését – a 10. fejezet dokumentálja; ez a 9.15 alfejezetben bemutatott Filmek oldalt váltja fel.

A teljes rendszer konténerizációját (Docker Compose, nginx reverse proxy) a 15. fejezet dokumentálja – ennek gyakorlati alapjai (multi-stage Dockerfile-ok mindkét szolgáltatáshoz, a 8.7 alfejezetben feltárt build-hibák javításai) már ebben és a megelőző fejezetekben elkészültek; a 15. fejezet feladata ezek rendszerszintű, összefüggő bemutatása.
