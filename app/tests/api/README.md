# API/integrációs tesztek

A dolgozat 16. fejezetében leírt középső tesztelési szint: `curl`-alapú bash szkriptek, amelyek a **futó Docker Compose összeállítás** ellen (`http://localhost:8080`) ellenőrzik a szerveroldali viselkedést, valódi adatbázissal, fájlrendszerrel és ffmpeg-gel.

| Szkript | Fejezet | Mit ellenőriz |
|---|---|---|
| `10_mediakonyvtar_teszt.sh` | 10., 12. | szkennelés API-kulcs nélkül és helyi OMDb mock-szerverrel, kvóta-optimalizáció, kézi újrapárosítás, borítók életciklusa, lomtár és médiakönyvtár |
| `10_megosztott_konyvtar_teszt.sh` | 10. | megosztott mappa kijelölése médiakönyvtárnak |
| `11_fajlinformaciok_teszt.sh` | 11. | fájl- és mappainformációs végpontok (EXIF, kodekek, összesítés, jogosultság) |
| `12_drive_funkciok_teszt.sh` | 12. | megosztás és öröklődő jogosultság, lomtár, másolás, rendezés, keresés, mappaszín |
| `13_univerzalis_lejatszas_teszt.sh` | 13. | átcsomagolás, újrakódolás, sérült fájl, tekerés az átalakított kimeneten |
| `14_kontextualis_kereses_teszt.sh` | 14. | Galéria dátum- és névszűrő, Fájlok kereső, Filmek cím- és műfajszűrő |
| `valos_omdb_ellenorzes.sh` | 10. | egyszeri, kézi ellenőrzés a valódi OMDb-vel (nem része a sornak, kvótát használ) |

## Futtatás

```bash
cd app
docker compose up -d --build
bash tests/api/futtat_mind.sh
```

Előfeltételek: `bash` (Windows alatt Git Bash), `curl`, `python3`, `ffmpeg`/`ffprobe`, valamint hozzáférés a `docker` parancshoz (néhány ellenőrzés közvetlenül az adatbázist vagy a backend-konténer fájlrendszerét vizsgálja).

A `10_mediakonyvtar_teszt.sh` elindítja a helyi OMDb mock-szervert (`omdb_mock.py`, 18765-ös port), és a backendet ideiglenesen előbb API-kulcs nélkül (`compose.omdb-kulcs-nelkul.yml`), majd a mock-szerverrel (`compose.omdb-mock.yml`) indítja újra; a végén visszaállítja az `app/.env` szerinti beállítást. Ezért ezt a tesztet ne futtasd egyszerre a böngészős tesztekkel.

Minden szkript saját, egyedi teszt-felhasználókkal dolgozik, a végén véglegesen törli a létrehozott mappákat, és eltávolítja a teszt-felhasználókat. Az ideiglenes fájlok a `.work/` mappába kerülnek.
