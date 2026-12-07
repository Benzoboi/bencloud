# 1. Bevezetés és problémamegfogalmazás

## 1.1 Bevezetés

Az elmúlt évtizedben a digitális tartalmak – fényképek, videók, dokumentumok – mennyisége robbanásszerűen megnőtt, ezzel párhuzamosan pedig a felhasználók egyre nagyobb mértékben támaszkodnak felhőalapú szolgáltatásokra ezen tartalmak tárolására és elérésére. A kényelem mögött azonban valós adatvédelmi, biztonsági és anyagi kockázatok húzódnak meg: a felhasználó a saját adatai felett elveszíti a közvetlen kontrollt, és több, egymástól független, fizetős szolgáltatásra kényszerül támaszkodni ahhoz, hogy médiatartalmait kezelni és fogyasztani tudja.

Ez a szakdolgozat egy **otthoni média- és fájlszerver alkalmazás** architektúrájának megtervezésével és megvalósításával foglalkozik, amely választ ad ezekre a problémákra azáltal, hogy a felhasználó saját, otthoni infrastruktúráján biztosít egységes, biztonságos és távolról is elérhető felületet a fájlok és médiatartalmak kezelésére.

## 1.2 Probléma megfogalmazása

A jelenlegi piacon elérhető megoldások két, jellemzően egymástól elkülönülő kategóriába sorolhatók:

- **Felhőalapú tárhely- és fájlmegosztó szolgáltatások** (pl. Google Photos, Microsoft OneDrive) – kényelmes, automatikus szinkronizációt biztosítanak, de a felhasználó adatai harmadik fél szerverein, a felhasználó közvetlen kontrollja nélkül kerülnek tárolásra. Ez adatvédelmi kockázatot jelent, és hosszú távon folyamatos előfizetési költséggel jár.
- **Médiafogyasztó platformok** (pl. Netflix, iTunes) – kizárólag a szolgáltató által biztosított, licencelt tartalomra korlátozódnak, a felhasználó saját (pl. otthon digitalizált, vásárolt vagy készített) médiatartalmait nem képesek egységesen kezelni.

A két kategória szétválása azt eredményezi, hogy egy átlagos felhasználó több, egymástól független, fizetős előfizetésre kényszerül ahhoz, hogy mind a saját tartalmait tárolni és elérni, mind pedig azokat kényelmesen fogyasztani tudja. Ez a fragmentáltság nem csupán anyagilag megterhelő, hanem kényelmetlen is: a tartalom szétszórtan, több különálló alkalmazásban érhető el, egységes kezelőfelület nélkül.

Mindezek mellett a bizalmas, személyes tartalmak (családi fotók, dokumentumok) külső szerverekre történő feltöltése olyan adatvédelmi kockázatot is jelent, amelyet egyre több felhasználó szeretne elkerülni, ugyanakkor a piacon elérhető, otthoni üzemeltetésre alkalmas alternatívák (pl. NAS-gyártói szoftverek) gyakran zárt, nehezen bővíthető rendszerek, amelyek mélyebb testreszabása korlátozott.

## 1.3 A projekt megoldási koncepciója

A dolgozat keretében fejlesztett alkalmazás az alábbi szempontok mentén nyújt választ a fent megfogalmazott problémákra:

**Adatbiztonság és kontroll.** Az alkalmazás teljes egészében a felhasználó saját (otthoni) infrastruktúráján fut, konténerizált formában. A tárolt fájlok soha nem kerülnek külső, harmadik fél által üzemeltetett szerverre, ezáltal megszűnik a felhőszolgáltatóktól való adatvédelmi és üzleti függőség.

**Egységes platform.** A rendszer egyetlen webes felületen biztosítja mind a fájlkezelést (feltöltés, rendszerezés, megosztás), mind a médiafogyasztást (képek böngészése, videó streamelés), kiváltva ezzel több különálló, fizetős szolgáltatás egyidejű használatának szükségességét.

**Távoli hozzáférés.** A felhasználó – megfelelő jogosultsággal – bárhonnan, böngészőn keresztül elérheti a saját szerverén tárolt tartalmakat, anélkül, hogy az adatok elhagynák az otthoni infrastruktúrát.

**Nyílt és bővíthető architektúra.** A rendszer moduláris, jól definiált rétegekre bontott architektúrával (frontend, backend, adatbázis, fájltárolási absztrakció) készül, amely lehetővé teszi a későbbi funkcióbővítést – például streaming-optimalizálást, finomabb jogosultságkezelést vagy natív mobilalkalmazás csatlakoztatását – anélkül, hogy a meglévő rendszert alapjaiban kellene átalakítani.

## 1.4 Célkitűzés

A szakdolgozat célja egy olyan otthoni média- és fájlszerver alkalmazás architektúrájának megtervezése és prototípus szintű megvalósítása, amely:

1. biztonságos felhasználókezelést és finomszemcsés jogosultságkezelést biztosít (ki milyen fájlhoz/mappához férhet hozzá);
2. támogatja a fájlok és médiatartalmak feltöltését, rendszerezését, letöltését és – kép/videó esetén – böngészőben történő közvetlen megtekintését/lejátszását (streaming);
3. reszponzív, modern webes felhasználói felületet nyújt, amely asztali és mobil böngészőből egyaránt kényelmesen használható;
4. konténerizált (Docker) formában kerül csomagolásra, így egyszerűen telepíthető és üzemeltethető otthoni környezetben is;
5. az architekturális döntések (technológiai stack, rétegek, adatmodell) alapos, dokumentált indoklással kerülnek bemutatásra, hogy a rendszer más fejlesztő számára is követhető és továbbfejleszthető legyen.

A dolgozat nem célja egy, a piacon elérhető megoldásokkal (Plex, Nextcloud, Immich) teljes funkcionalitásban versenyző, éles üzemi rendszer létrehozása – a hangsúly az architektúra tudatos megtervezésén, a kulcsfontosságú funkciók (felhasználókezelés, jogosultságok, fájl-/médiakezelés) szakszerű megvalósításán, valamint a döntések alapos, szakmai indoklásán van.

## 1.5 A dolgozat felépítése

A dolgozat a probléma és a piaci kontextus bemutatása (2. fejezet: piackutatás) után a követelmények rögzítésével (3. fejezet) folytatódik, majd a rendszer architektúráját és adatmodelljét mutatja be (4–5. fejezet). Ezt követően fejezetenként halad végig a rendszer főbb komponensein – backend alapok, felhasználókezelés és jogosultságok, fájl- és médiakezelés, frontend –, minden esetben előbb a tervezési döntéseket, majd az azokra épülő megvalósítást ismertetve (6–9. fejezet). A komponensek sorát öt, a fejlesztés során a felület használatából született követelménycsoport zárja: a médiakönyvtár és a külső metaadat-integráció (10. fejezet), a felhasználói felület újratervezése a helyi menüvel, a fájlinformációs panellel és az új médianézegetővel (11. fejezet), a Drive-szerű fájlkezelési funkciók – megosztás, lomtár, keresés, rendezés, áthelyezés, másolás, többes kijelölés és mappaszín (12. fejezet) –, az univerzális lejátszás és a nagy fájlok kezelése (13. fejezet), valamint a keresés kontextuális, oldalankénti átalakítása (14. fejezet). A dolgozat a konténerizációs megoldás (15. fejezet) és a tesztelési stratégia (16. fejezet) bemutatásával, végül az eredmények összegzésével és a továbbfejlesztési lehetőségek kijelölésével zárul (17. fejezet).
