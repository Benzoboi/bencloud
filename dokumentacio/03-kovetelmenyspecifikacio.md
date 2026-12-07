# 3. Követelményspecifikáció

## 3.1 A követelmények forrása

A követelmények elsődleges forrása a hivatalos feladat-kiíró lap ([leiras.txt](../leiras.txt)), amelyet a piackutatás (2. fejezet) tanulságai alapján pontosítunk és bontunk le konkrét, ellenőrizhető funkcionális és nem-funkcionális követelményekre. A követelmények **MoSCoW-priorizálással** (Must have / Should have / Could have) kerülnek besorolásra, hogy a projekt hatóköre (scope) a szakdolgozat keretei között reális és végigvihető maradjon, ugyanakkor a „Could have” elemek a 17. fejezetben (továbbfejlesztési lehetőségek) is visszaköszönnek. A MoSCoW-módszert (Clegg és Barker, 1994) azért választottuk, mert egyszerű, és jól illik egy kötött határidejű, egyszemélyes projekthez: előre kijelöli azt a minimumot, amely nélkül a dolgozat célja nem teljesülne, és azt is, mi hagyható el, ha kevés az idő.

## 3.2 Szereplők (aktorok)

| Szereplő | Leírás |
|---|---|
| **Vendég (nem hitelesített felhasználó)** | *Tervezett, de nem valósult meg.* A nyilvános megosztási linken (FR-6) keresztül, bejelentkezés nélkül érhetett volna el tartalmat. Mivel az FR-6 nem készült el (12.11), a jelenlegi rendszerben bejelentkezés nélkül semmilyen tartalom nem érhető el. |
| **Regisztrált felhasználó** | Saját fájljait/mappáit tölti fel, rendszerezi, tekinti meg; jogosultságot kaphat mások tartalmaihoz. |
| **Rendszergazda (admin)** | Felhasználók kezelése (létrehozás, tiltás, szerepkör-módosítás), rendszerszintű beállítások. |

## 3.3 Funkcionális követelmények

### Felhasználókezelés és jogosultságok

| Azon. | Követelmény | Prioritás |
|---|---|---|
| FR-1 | A rendszer lehetővé teszi felhasználók regisztrációját (e-mail/felhasználónév + jelszó) és bejelentkezését. | Must |
| FR-2 | A jelszavak kizárólag hash-elt (soha nem plain text) formában kerülnek tárolásra. | Must |
| FR-3 | A rendszer JWT-alapú munkamenet-kezelést valósít meg (access + refresh token). | Must |
| FR-4 | A rendszer legalább két szerepkört támogat: `admin` és `user`. | Must |
| FR-5 | Egy felhasználó mappa-/fájlszinten oszthatja meg tartalmát más regisztrált felhasználóval, olvasási vagy szerkesztési joggal. | Must |
| FR-6 | Egy felhasználó lejárati idővel és/vagy jelszóval védett, nyilvános megosztási linket hozhat létre egy fájlhoz/mappához. | Should |
| FR-7 | Az admin felhasználói fiókokat listázhat, tilthat le, illetve módosíthatja szerepkörüket. | Should |

### Fájl- és médiakezelés

| Azon. | Követelmény | Prioritás |
|---|---|---|
| FR-8 | A felhasználó fájlokat tölthet fel (egyesével és tömegesen), mappastruktúrába rendezve. | Must |
| FR-9 | A felhasználó mappákat hozhat létre, nevezhet át, mozgathat és törölhet. | Must |
| FR-10 | A felhasználó letöltheti a saját, illetve a számára megosztott fájlokat. | Must |
| FR-11 | Kép típusú fájlokhoz a rendszer automatikusan miniatűrt (thumbnail) generál. | Must |
| FR-12 | Videó típusú fájlokhoz a rendszer automatikusan előnézeti képkockát generál. | Should |
| FR-13 | Videó- és hangfájlok böngészőben, HTTP range-request alapú streameléssel, letöltés nélkül lejátszhatók. | Must |
| FR-14 | Kép típusú fájlok böngészőben, galérianézetben megtekinthetők (nagyítás, lapozás). | Must |
| FR-15 | A rendszer fájlnév és (később, opcionálisan) alapvető metaadat szerinti keresést biztosít. | Could |
| FR-16 | A rendszer EXIF-alapú alapmetaadatokat (felvétel dátuma, felbontás) jelenít meg képekhez. | Could |

### Médiakönyvtár és metaadatok

Ezt a követelménycsoportot a 9. fejezet elkészülte után, a Filmek oldal használata során azonosítottuk: a fájlnév és a videóból generált képkocka önmagában nem ad moziszerű böngészési élményt, és a felhasználó a filmjeit jellemzően egyetlen dedikált mappában tartja, nem az összes videója között elszórva. A csoport megvalósítását a 10. fejezet dokumentálja.

| Azon. | Követelmény | Prioritás |
|---|---|---|
| FR-21 | A felhasználó egy meglévő – saját, vagy vele legalább megtekintésre megosztott – mappáját film- vagy sorozatkönyvtárként jelölheti ki; a tárolás módja ettől nem változik (a megosztott mappára kiterjesztés a 12. fejezet megosztás-funkciója után, a 10.10 alfejezetben készült). | Must |
| FR-22 | A rendszer a könyvtár mappáját (almappáival együtt) átvizsgálva, a fájlnevek alapján felismeri a filmeket, illetve a sorozatok évad/epizód szerkezetét. | Must |
| FR-23 | A rendszer külső, nyilvános metaadat-szolgáltatásból borítót és leíró adatokat (év, cselekmény, műfaj, rendező, szereplők, értékelés) tölt le, és azokat helyben tárolja. | Should |
| FR-24 | A felhasználó kézzel javíthatja a hibás automatikus felismerést. | Should |
| FR-25 | A filmek és sorozatok borítós, moziszerű felületen böngészhetők, adatlappal és sorozatoknál évad/epizód bontással. | Must |
| FR-26 | A külső metaadat-lekérés opcionális: API-kulcs hiányában a könyvtár a fájlnevek alapján, külső hívás nélkül is használható marad. | Must |

Az FR-23 tudatos feszültségben áll az NFR-2 követelménnyel (nincs kötelező külső függőség); ezt az ellentmondást az FR-26 oldja fel, a részletes indoklás a 10.3 alfejezetben található.

### Frontend / felhasználói felület

| Azon. | Követelmény | Prioritás |
|---|---|---|
| FR-17 | A felhasználói felület reszponzív, asztali és mobil böngészőben egyaránt használható. | Must |
| FR-18 | A felület fájlböngésző (rács- és listanézet) formájában jeleníti meg a mappastruktúrát. | Must |
| FR-19 | Feltöltés közben a felhasználó valós idejű folyamatjelzést lát. | Should |
| FR-20 | A felület sötét/világos témát támogat. | Could |

### Felület és fájlműveletek

Ezt a követelménycsoportot a 10. fejezet elkészülte után, a felület napi használata során fogalmaztuk meg: a fájlműveletek egy csak egérmutatásra megjelenő gomb mögött voltak, a fájlokról a nevükön és a méretükön kívül semmilyen adat nem volt elérhető, a nézegető pedig nem tudott nagyítani, a nagyított képet mozgatni, és a fájlok között gyorsan váltani. A csoport megvalósítását a 11. fejezet dokumentálja.

| Azon. | Követelmény | Prioritás |
|---|---|---|
| FR-27 | A fájlokon és mappákon végezhető műveletek (megnyitás, letöltés, átnevezés, információ, törlés) jobb kattintással megnyíló helyi menüből is elérhetők; érintőképernyőn ugyanez a menü egy mindig látható gombbal nyílik. | Must |
| FR-28 | A felhasználó fájlt és mappát törölhet a felületről; a visszafordíthatatlan törlés megerősítést kér, mappánál a törlendő tartalom összesítésével. | Must |
| FR-29 | A felület megjeleníti a fájlok részletes adatait (név, kiterjesztés, típus, méret, feltöltés és módosítás ideje, hely), képeknél a felbontást és az EXIF-adatokat, videóknál és hangfájloknál a hosszt, a felbontást és a kodekeket; mappáknál a tartalom összesítését. | Must |
| FR-30 | A kép- és videónézegető támogatja a nagyítást (görgő, dupla kattintás, csippentés), a nagyított kép mozgatását és a lapozást (nyilak, húzás, bélyegképsáv); a nézegetőből is elérhető az információs panel és a törlés. | Must |
| FR-31 | A gyakori műveletek billentyűzetről is elérhetők (pl. F2 átnevezés, Del törlés, I információ; a lejátszóban szóköz, nyilak, M, F). | Should |
| FR-32 | A felület egységes, modern vizuális nyelvet használ (közös színek, tipográfia, térközök és visszajelzések), világos és sötét témában egyaránt. | Should |

Az FR-29 a korábban „Could” prioritású FR-16 (EXIF-alapú alapmetaadatok) megvalósítását is magában foglalja.

### Drive-szerű fájlkezelési funkciók

Ezt a követelménycsoportot a 11. fejezet elkészülte után, a hasonló megoldások (2. fejezet) ismételt áttekintése során fogalmaztuk meg: a felület addig egy jóindulatú, egyfelhasználós fájltárolóként működött, egy modern, több felhasználó között is használt felhőalapú fájlkezelőtől (pl. Google Drive) elvárt néhány alapfunkció nélkül – az áthelyezés és a másolás a felületről nem volt elérhető, a törlés azonnali és végleges volt, nem volt sem keresés, sem rendezés, sem tömeges művelet, és a megosztás (FR-5) sem terjedt ki a megosztott mappák tartalmára. A csoport megvalósítását a 12. fejezet dokumentálja.

| Azon. | Követelmény | Prioritás |
|---|---|---|
| FR-33 | A felhasználó a felületen más mappába helyezheti át, illetve másolhatja a fájljait és mappáit (az áthelyezés az FR-9-ben már szerepelt mappákra, itt kap teljes felületet és terjed ki fájlokra is; a másolás új képesség). | Must |
| FR-34 | A felhasználó egyszerre több fájlt/mappát is kijelölhet, és a kijelölésen tömegesen hajthat végre letöltést, áthelyezést és törlést. | Should |
| FR-35 | A törlés nem azonnali és végleges, hanem lomtárba helyezés; a lomtárban lévő elem onnan visszaállítható vagy véglegesen törölhető (az FR-9 és az FR-28 „törölhet” igéjének biztonságosabb megvalósítása). | Must |
| FR-36 | A felhasználó fájlnév alapján kereshet a saját és a vele megosztott tartalmak között (az FR-15 „Could” elem megvalósítása, kiterjesztve a megosztott tartalmakra). | Should |
| FR-37 | A fájlböngésző listája név, létrehozás ideje vagy méret szerint, növekvő vagy csökkenő sorrendben rendezhető. | Could |
| FR-38 | A felhasználó vizuális megkülönböztetés céljából színt rendelhet a mappáihoz. | Could |
| FR-39 | Egy mappa megosztása (FR-5) a teljes tartalmára – almappáira és fájljaira – is kiterjed, és a jogosultságot kapott felhasználó számára önálló felületi nézet listázza a vele megosztott elemeket. | Must |

### Univerzális lejátszás és nagy fájlok kezelése

Ezt a követelménycsoportot a 12. fejezet elkészülte után, a rendszer valódi, otthoni méretű tartalommal (több gigabájtos filmfájlok, telefonnal/kamerával rögzített, gyakran nem MP4/WebM formátumú videók) való használata során azonosítottuk: a lejátszó a fájlt mindig az eredeti kódolásában, feldolgozás nélkül adta át a böngészőnek, ami sok, a gyakorlatban valóban előforduló videofájlnál nem játszható le; a feltöltés pedig egy 2 GB-os korláton mindig elbukott, jóval a valódi filmfájlok mérete alatt. A csoport megvalósítását a 13. fejezet dokumentálja.

| Azon. | Követelmény | Prioritás |
|---|---|---|
| FR-40 | A rendszer a böngésző számára natívan nem lejátszható videofájlokat automatikusan, az első lejátszási kísérletkor böngészőkompatibilis alakra hozza (az FR-13 alapszintű streamelésének kiterjesztése tetszőleges bemeneti formátumra). | Should |
| FR-41 | A rendszer a feltöltés méretét és időtartamát otthoni, több tíz gigabájtos fájlokhoz (pl. UHD filmek) igazítja, nem csak kis/közepes méretű fájlokhoz (az FR-8 kiterjesztése). | Must |

### Kontextuális keresés

Ezt a követelménycsoportot a 12. fejezet keresés-funkciójának éles használata során azonosítottuk: az önálló, mindig látható „Keresés” menüpont és a hozzá tartozó, mindent egy listában felsoroló találati oldal a napi használatban idegennek hatott a Fájlok/Galéria/Filmek oldalak saját, adott tartalomtípusra szabott böngészési élményéhez képest – a felhasználó nem egy általános, a teljes fájltárra kiterjedő keresést szeretett volna indítani, hanem az éppen nézett oldal tartalmát szűkíteni, az adott tartalomtípusra jellemző szempont (mikor készült egy fénykép, milyen címmel/műfajjal fut egy film) szerint. A csoport megvalósítását a 14. fejezet dokumentálja.

| Azon. | Követelmény | Prioritás |
|---|---|---|
| FR-42 | A Galéria a fényképek listáját névtöredék mellett a felvétel időpontja (EXIF-dátum) szerinti tartományra is szűkíti (az FR-16 EXIF-alapú metaadat-megjelenítésére építve, azt szűrési szempontként is felhasználva). | Should |
| FR-43 | A Filmek/Sorozatok oldal a könyvtár címeit cím-töredék és a szkennelt metaadatból (FR-23) származó műfaj szerint szűri, a saját fejlécébe épített vezérlőkkel. | Could |

## 3.4 Nem-funkcionális követelmények

| Azon. | Követelmény | Kategória |
|---|---|---|
| NFR-1 | A rendszer minden komponense (frontend, backend, adatbázis, reverse proxy) Docker konténerben fut, `docker compose up` paranccsal indítható. | Telepíthetőség |
| NFR-2 | A rendszer kizárólag a felhasználó saját infrastruktúráján tárol adatot; nincs kötelező külső (harmadik féltől üzemeltetett) fiók- vagy relészolgáltatás-függőség. | Adatvédelem |
| NFR-3 | Minden API-végpont, amely felhasználói adatot érint, hitelesítést és jogosultság-ellenőrzést végez a kiszolgálás előtt. | Biztonság |
| NFR-4 | A fájlrendszeri elérési utak kezelése kizárja a könyvtár-bejárásos (path traversal) támadásokat. | Biztonság |
| NFR-5 | A videó streamelés HTTP range-requestek (206 Partial Content) támogatásával valósul meg, hogy a lejátszás ne igényelje a teljes fájl előzetes letöltését. | Teljesítmény |
| NFR-6 | A rendszer nagyméretű mappák (több száz elem) esetén is lapozott (paginated) listázást biztosít a frontend felé. | Teljesítmény |
| NFR-7 | A backend rétegzett, moduláris architektúrában készül (kontroller / szolgáltatás / adatelérési réteg elkülönítve), a fájltárolás pedig egyetlen tárolási szolgáltatás mögött, hogy a tárolási backend (helyi lemez → objektumtároló) később cserélhető legyen. | Karbantarthatóság / bővíthetőség |
| NFR-8 | A rendszer kulcsfontosságú üzleti logikáját (auth, jogosultság-ellenőrzés, fájlkezelés) automatizált tesztek fedik le. | Minőségbiztosítás |
| NFR-9 | A dokumentáció minden architekturális döntést és a fő komponensek működését magyar nyelven, a védésre alkalmas részletességgel dokumentálja. | Dokumentáltság |

## 3.5 Hatókör-lehatárolás (Out of scope)

A szakdolgozat kereteit meghaladó, ezért explicit módon **nem** célkitűzés (lásd 17. fejezet, továbbfejlesztési lehetőségek):

- Gépi tanulás alapú funkciók (arc-/objektumfelismerés, automatikus címkézés).
- Natív mobilalkalmazás fejlesztése (csak reszponzív webes felület).
- Élő, adaptív bitráta-váltós videó-streaming (több minőségi szint, a kliens sávszélességéhez igazodva) professzionális szintű megvalósítása – ez továbbra sem célkitűzés. Az FR-40 (13. fejezet) ennél szűkebb: nem élő és nem adaptív, hanem egyszeri, gyorsítótárazott, egyetlen minőségi profilra történő átalakítás, kizárólag a böngészőben egyébként lejátszhatatlan fájlokhoz – az adaptív bitráta a 17. fejezetben továbbfejlesztési lehetőségként szerepel.
- Többszerveres, horizontálisan skálázott üzemeltetés – a cél egyetlen otthoni szerveren futó, egyfelhasználós/kisháztartási méretű telepítés.
