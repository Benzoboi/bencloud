# BenCloud – otthoni média- és fájlszerver

A szakdolgozatom a Széchenyi István Egyetem mérnökinformatikus BSc szakán.

A családi fotók és a személyes fájlok jellemzően a Google-nél vagy a Microsoftnál vannak, a filmekhez pedig több előfizetés kell. A BenCloud mindezt egy helyre hozza: otthoni szerveren fut, böngészőből bárhonnan elérhető, az adatok pedig otthon maradnak.

## Funkciók

- Fájlok és médiák feltöltése, letöltése, streamelése, mappák és megosztás
- Felhasználók és jogosultságok kezelése
- Médiakönyvtár, ami a fájlnévből felismeri a filmeket és sorozatokat, és hozzájuk tölti az adatokat
- Lejátszás közvetlenül a böngészőben, kontextuális keresés

## Technológiák

TypeScript, Next.js, React, Tailwind, NestJS, PostgreSQL, Prisma, Docker, Nginx

## Tesztelés

Három szinten: Jest unit tesztek, API-integrációs tesztek és Playwright E2E tesztek a production Docker-környezet ellen.

## Futtatás

```
cd app
cp .env.example .env    # töltsd ki a saját értékeiddel
docker compose up -d --build
```

## Dokumentáció

A szakdolgozat fejezetei a [`dokumentacio`](dokumentacio/00-tartalomjegyzek.md) mappában vannak.
