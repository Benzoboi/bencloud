# 6. Backend alapok és technológiai döntések

## 6.1 Projekt-scaffold

A backend a hivatalos **NestJS CLI**-vel (`@nestjs/cli`) került létrehozásra (`nest new backend`), TypeScript alapon, Express HTTP-adapterrel (`@nestjs/platform-express`). Ez biztosítja a 4. fejezetben leírt moduláris, dependency injection-alapú architektúra kereteit már a projekt indulásakor.

## 6.2 Prisma integráció

Az adatbázis-réteghez a **Prisma ORM 7.x** verziója került beépítésre. Fontos, hogy a Prisma 7 architekturálisan eltér a korábbi (5.x/6.x) verzióktól:

- a kliens generálása egyedi kimeneti mappába történik (`generated/prisma`), nem a `node_modules/@prisma/client` alá – ez explicit importot igényel (`from '../../generated/prisma/client'`), ahelyett hogy a `@prisma/client` csomagból importálnánk;
- a kapcsolódás **driver adapteren** keresztül történik (`@prisma/adapter-pg` + `pg`), nem a beépített, natív Rust-motoron keresztül;
- a CLI konfigurációja `prisma.config.ts` fájlban él, nem a `schema.prisma`-ban elhelyezett `datasource url`-en keresztül (bár a `datasource` blokk maga is szükséges).

Ennek megfelelően a `PrismaService` ([src/prisma/prisma.service.ts](../app/backend/src/prisma/prisma.service.ts)) a generált klienst egy `PrismaPg` adapterrel példányosítja, és a NestJS életciklus-eseményeihez (`onModuleInit`/`onModuleDestroy`) köti a kapcsolat nyitását/zárását:

```typescript
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  }
  async onModuleInit() { await this.$connect(); }
  async onModuleDestroy() { await this.$disconnect(); }
}
```

A `PrismaModule` `@Global()` dekorátorral van ellátva, így a `PrismaService` minden más modulban (Auth, Users, Folders, Files, Media, Permissions) közvetlenül injektálható, anélkül hogy minden modulnak külön importálnia kellene.

## 6.3 Globális beállítások (`main.ts`)

A `main.ts`-ben két, a teljes alkalmazásra érvényes beállítás került rögzítésre:

- **`setGlobalPrefix('api')`** – minden végpont a `/api` előtag alatt érhető el, ami megfelel az nginx reverse proxy útvonal-szétválasztásának (lásd 15. fejezet: `/api/` → backend, minden más → frontend).
- **`ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`** – minden bejövő kérést a DTO-kban (`class-validator` dekorátorokkal) leírt szabályok szerint ellenőriz. A `whitelist` a nem deklarált mezőket kiszűrné, a `forbidNonWhitelisted` miatt azonban ilyen mező esetén a kérés 400-as hibával elutasításra kerül; az érvényes adat pedig automatikusan a DTO osztály példányává alakul (`transform`). Ez a bemeneti validáció az NFR-3 (biztonság) követelmény egyik alappillére: egyetlen kontroller sem kap nyers, ellenőrizetlen bemenetet.

## 6.4 Miért NestJS és nem Express közvetlenül?

A döntés indoklása részletesen a 4.5 alfejezetben szerepel; itt a konkrét, scaffold szintű különbséget emeljük ki: a NestJS a modulokat, a dependency injectiont és a guard-okat **keretrendszeri szinten**, konvencióként kényszeríti ki, míg egy sima Express alkalmazásban ugyanezt a rétegzést a fejlesztőnek kellene manuálisan, konvenció nélkül felépítenie és a projekt egész élettartama alatt fegyelmezetten betartania. Egy szakdolgozati projekt keretei között, ahol az architektúra tudatossága a fő értékelési szempont, ez a kikényszerített konvenció közvetlen előnyt jelent.

## 6.5 Következő lépés

A 6.2–6.3 pontokban leírt alapokra épül a 7. fejezetben tárgyalt felhasználókezelés és jogosultságkezelés (AuthModule, UsersModule, PermissionsModule), amely az első üzleti logikát tartalmazó modulokat vezeti be a `PrismaService`-re támaszkodva.
