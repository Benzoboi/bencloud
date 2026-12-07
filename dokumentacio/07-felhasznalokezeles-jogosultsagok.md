# 7. Felhasználókezelés és jogosultságok

## 7.1 Áttekintés és lefedett követelmények

A fejezet a 6. fejezetben lefektetett backend-alapokra (NestJS scaffold, Prisma, globális `ValidationPipe`) épülő első üzleti logikai réteget dokumentálja: az `AuthModule`, a `UsersModule` és a `PermissionsModule` együttesét. Ez a három modul fedi le a 3. fejezet felhasználókezelési és jogosultsági követelményeit:

| Azon. | Követelmény | Megvalósítja |
|---|---|---|
| FR-1 | Regisztráció és bejelentkezés | `AuthModule` (`AuthService.register`/`login`) |
| FR-2 | Jelszavak kizárólag hash-elve | `AuthService` – `bcrypt`, 12 rounds |
| FR-3 | JWT-alapú munkamenet (access + refresh) | `AuthModule` – `AuthService.issueTokens`/`refresh` |
| FR-4 | Legalább két szerepkör (`admin`, `user`) | Prisma `Role` enum + `RolesGuard` |
| FR-5 | Mappa-/fájlszintű megosztás más felhasználóval | `PermissionsModule` (`PermissionsService`) – adatmodell és ellenőrzési logika kész, végponti kiszolgálása a 8. fejezetben (Folders/Files) |
| FR-7 | Admin felhasználókezelés (lista, tiltás, szerepkör) | `UsersModule` (`UsersController`, `Roles('ADMIN')`) |
| NFR-3 | Minden felhasználói adatot érintő végpont hitelesít és jogosultságot ellenőriz | `JwtAuthGuard` + `RolesGuard`, minden `UsersController` végponton |

FR-6 (jelszóval/lejárattal védett publikus megosztási link) a `ShareLink` entitáson keresztül (5. fejezet) csak adatmodell-szinten készült el; a végpontjai végül elmaradtak (12.11, 17.4).

## 7.2 Regisztráció és bejelentkezés

A regisztráció ([auth.service.ts](../app/backend/src/auth/auth.service.ts)) először egyesített `email`/`username` ütközés-ellenőrzést végez, majd `bcrypt`-tel hash-eli a jelszót:

```typescript
async register(dto: RegisterDto): Promise<TokenPair> {
  const existing = await this.prisma.user.findFirst({
    where: { OR: [{ email: dto.email }, { username: dto.username }] },
  });
  if (existing) {
    throw new ConflictException('Az e-mail cím vagy a felhasználónév már foglalt.');
  }
  const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
  const user = await this.prisma.user.create({
    data: { email: dto.email, username: dto.username, passwordHash },
  });
  return this.issueTokens(user.id, user.role);
}
```

A `BCRYPT_ROUNDS = 12` érték tudatos kompromisszum: ez a bcrypt ajánlott minimuma jelenlegi hardveren belátható idejű (de brute-force szempontból még mindig drága) hash-eléshez. A bemeneti validáció ([register.dto.ts](../app/backend/src/auth/dto/register.dto.ts)) `class-validator` dekorátorokkal fut le a kontrollerbe érkezés előtt (a 6.3-ban leírt globális `ValidationPipe` révén): érvényes e-mail formátum, 3–32 karakteres, csak `[a-zA-Z0-9_.-]` karaktereket tartalmazó felhasználónév, és 8–72 karakteres jelszó (a 72 karakteres felső korlát a bcrypt algoritmus saját, 72 bájtos bemeneti korlátjából adódik).

A bejelentkezés ([auth.service.ts](../app/backend/src/auth/auth.service.ts)) szándékosan **azonos hibaüzenetet** ad vissza, függetlenül attól, hogy a megadott e-mail cím nem létezik, a fiók inaktív, vagy a jelszó hibás:

```typescript
async login(dto: LoginDto): Promise<TokenPair> {
  const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
  if (!user || !user.isActive) {
    throw new UnauthorizedException('Hibás e-mail cím vagy jelszó.');
  }
  const passwordMatches = await bcrypt.compare(dto.password, user.passwordHash);
  if (!passwordMatches) {
    throw new UnauthorizedException('Hibás e-mail cím vagy jelszó.');
  }
  return this.issueTokens(user.id, user.role);
}
```

Ez a felhasználónév-enumerációs támadások (username enumeration) elleni alapvető védelem: egy támadó a hibaüzenetből nem tudja megkülönböztetni, hogy egy adott e-mail cím egyáltalán létezik-e a rendszerben.

## 7.3 JWT-alapú munkamenetkezelés

A rendszer az FR-3 követelménynek megfelelően **access + refresh token** párt bocsát ki (`issueTokens`, [auth.service.ts](../app/backend/src/auth/auth.service.ts)):

| Token | Élettartam | Titkosító kulcs | Tárolás |
|---|---|---|---|
| Access token | 15 perc | `JWT_ACCESS_SECRET` | Csak kliensoldalon (nem perzisztált szerveroldalon) |
| Refresh token | 7 nap | `JWT_REFRESH_SECRET` | SHA-256 hash formában, `RefreshToken` táblában (5. fejezet) |

A két token **külön titkos kulccsal** van aláírva – ez azt jelenti, hogy egy kompromittálódott access token titkos kulcsa önmagában nem lenne elég új refresh tokenek hamisításához, és fordítva. A refresh token soha nem kerül plaintext formában adatbázisba: a `hashToken` egy egyirányú SHA-256 hash-t képez, amelyet a `refresh()` metódus a bejövő token újra-hash-elésével hasonlít össze – így egy adatbázis-kompromittálódás esetén a tárolt hash-ekből nem állítható vissza felhasználható token (ugyanaz az elv, mint az 5.3-ban leírt `REFRESH_TOKEN` entitásnál).

**Refresh token rotáció:** minden sikeres `/auth/refresh` hívás azonnal visszavonja (`revoked = true`) a felhasznált refresh tokent, és egy teljesen új access+refresh párt bocsát ki:

```typescript
// Refresh token rotáció: a felhasznált token azonnal visszavonásra kerül.
await this.prisma.refreshToken.update({
  where: { id: stored.id },
  data: { revoked: true },
});
```

Ennek biztonsági haszna, hogy minden refresh token csak egyszer használható fel. Ha egy ellopott tokent a támadó használ fel először, a jogos kliens következő frissítési kísérlete már visszavont tokenbe ütközik, és a felhasználónak újra be kell jelentkeznie. Az OAuth 2.0 biztonsági ajánlása (RFC 9700) ennél tovább megy: ha a szerver már visszavont tokent kap, a felhasználó összes aktív refresh tokenjét is visszavonja, így a támadó által megszerzett új token is érvényét veszti. Ez az újrafelhasználás-észlelés a jelenlegi megvalósításban nem szerepel; a 17.4 alfejezet továbbfejlesztési lehetőségként említi.

A hitelesítési folyamat (regisztráció → védett kérés → frissítés → kijelentkezés) teljes szekvenciáját a 7.1 ábra mutatja be.

**7.1 ábra – hitelesítési és tokenfrissítési folyamat** (forrás: [diagrams/hitelesites-folyamat.mmd](diagrams/hitelesites-folyamat.mmd))

```mermaid
sequenceDiagram
    participant K as Kliens (böngésző)
    participant N as Nginx
    participant A as AuthModule
    participant S as JwtStrategy (guard)
    participant U as UsersController
    participant D as PostgreSQL (User, RefreshToken)

    K->>N: POST /api/auth/register {email, username, password}
    N->>A: proxy_pass
    A->>D: findFirst (email/username ütközés?)
    D-->>A: nincs találat
    A->>A: bcrypt.hash(password, 12)
    A->>D: User.create(passwordHash)
    A->>D: RefreshToken.create(hash(refreshToken))
    A-->>K: 201 {accessToken, refreshToken}

    Note over K,A: Bejelentkezés (login) ugyanígy, meglévő felhasználóra bcrypt.compare()-rel

    K->>N: GET /api/users/me (Authorization: Bearer accessToken)
    N->>S: proxy_pass
    S->>S: JWT aláírás + lejárat ellenőrzése
    S->>D: User.findUnique(payload.sub)
    D-->>S: user (isActive?)
    alt isActive === false
        S-->>K: 401 Unauthorized
    else isActive === true
        S->>U: továbbengedi (req.user)
        U->>D: User.findUnique (jelszó-hash nélkül)
        U-->>K: 200 {id, email, username, role, isActive, createdAt}
    end

    Note over K,D: Access token lejárta után: refresh

    K->>N: POST /api/auth/refresh {refreshToken}
    N->>A: proxy_pass
    A->>A: verifyAsync(refreshToken, JWT_REFRESH_SECRET)
    A->>D: RefreshToken.findFirst(hash, revoked=false, expiresAt>now)
    D-->>A: stored token
    A->>D: User.findUnique — a fiók még aktív?
    A->>D: RefreshToken.update(revoked=true) — rotáció
    A->>D: RefreshToken.create (új pár)
    A-->>K: 200 {accessToken, refreshToken}

    K->>N: POST /api/auth/logout {refreshToken}
    N->>A: proxy_pass
    A->>D: RefreshToken.updateMany(revoked=true)
    A-->>K: 200 OK
```

## 7.4 Kérésenkénti hitelesítés-ellenőrzés (`JwtStrategy`)

Minden védett végponthoz érkező kérésnél a `passport-jwt` stratégia ([jwt.strategy.ts](../app/backend/src/auth/strategies/jwt.strategy.ts)) a `Authorization: Bearer <token>` fejlécből nyeri ki és validálja az access tokent, majd a `validate()` metódusban **újra lekérdezi** a felhasználót az adatbázisból:

```typescript
async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
  const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user || !user.isActive) {
    throw new UnauthorizedException('A felhasználói fiók nem érhető el.');
  }
  return { userId: user.id, role: user.role };
}
```

Ez a döntés – miszerint egy önmagában stateless JWT validálásakor mégis adatbázis-lekérdezés történik – tudatos kompromisszum a tiszta állapotmentesség és az FR-7 (admin általi azonnali letiltás) között: ha ezt a lekérdezést kihagynánk, egy adminisztrátor által letiltott (`isActive = false`) felhasználó a meglévő, még nem lejárt access tokenjével (akár 15 percig) tovább használhatná a rendszert. A jelenlegi megoldással a letiltás a **következő kérésnél azonnal** érvényesül, az access token 15 perces élettartama csak a rosszul konfigurált JWT-titok esetén jelentene kockázatot, nem a letiltás késleltetésében.

## 7.5 Guard-ok és dekorátorok

A NestJS guard-mechanizmusa két, egymásra épülő szinten valósítja meg a hozzáférés-vezérlést:

- **`JwtAuthGuard`** ([jwt-auth.guard.ts](../app/backend/src/auth/guards/jwt-auth.guard.ts)) – a `passport`-alapú `AuthGuard('jwt')` vékony becsomagolása; minden hitelesítést igénylő kontrolleren/végponton `@UseGuards(JwtAuthGuard)`-ként kerül alkalmazásra.
- **`RolesGuard`** ([roles.guard.ts](../app/backend/src/auth/guards/roles.guard.ts)) – a `Reflector.getAllAndOverride` segítségével olvassa ki a `@Roles(...)` dekorátorral ([roles.decorator.ts](../app/backend/src/auth/decorators/roles.decorator.ts)) a handler-re vagy a kontroller-osztályra rögzített metaadatot, és csak akkor enged tovább, ha a hitelesített felhasználó szerepköre szerepel a listában – egyébként `ForbiddenException`-t dob.

Fontos, hogy a `RolesGuard` önmagában **nem** hitelesít – feltételezi, hogy a `JwtAuthGuard` már lefutott és `request.user`-t beállította. Emiatt a két guard mindig együtt, meghatározott sorrendben kerül alkalmazásra, ahogy azt a `UsersController` mutatja ([users.controller.ts](../app/backend/src/users/users.controller.ts)):

```typescript
@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) { ... }

  @Get()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  findAll() { ... }
}
```

A `@CurrentUser()` paraméter-dekorátor ([current-user.decorator.ts](../app/backend/src/auth/decorators/current-user.decorator.ts)) a guard által a requestre írt `user` objektumot emeli ki, elkerülve, hogy minden kontroller-metódusban ismétlődő `request.user` hivatkozás jelenjen meg – ez az NFR-3 által megkövetelt, minden végponton kötelező jogosultság-ellenőrzést kényelmesen, deklaratív módon (dekorátorokkal) teszi kikényszeríthetővé, és emberi hibából (elfelejtett ellenőrzés) fakadó biztonsági rést zár ki.

## 7.6 Felhasználókezelés (`UsersModule`) – FR-7

A `UsersController` eredetileg négy végpontot biztosított; a 12. fejezetben egy ötödik, a megosztás felhasználókeresője is bekerült:

| Végpont | Jogosultság | Funkció |
|---|---|---|
| `GET /api/users/me` | bejelentkezett felhasználó | saját profil lekérdezése |
| `GET /api/users` | `ADMIN` | összes felhasználó listázása |
| `PATCH /api/users/:id/role` | `ADMIN` | szerepkör módosítása (`ADMIN`/`USER`) |
| `PATCH /api/users/:id/active` | `ADMIN` | fiók ki-/bekapcsolása |
| `GET /api/users/lookup` | bejelentkezett felhasználó | felhasználókereső a megosztáshoz (12. fejezet) |

A `UsersService` ([users.service.ts](../app/backend/src/users/users.service.ts)) minden lekérdezésnél egy explicit `SAFE_USER_SELECT` projekciót használ, amely **kizárja** a `passwordHash` mezőt:

```typescript
const SAFE_USER_SELECT = {
  id: true, email: true, username: true, role: true, isActive: true, createdAt: true,
} as const;
```

Ez tudatos védelem az esetleges jövőbeli hiba ellen, hogy egy új végpont véletlenül a teljes `User` rekordot (a hash-elt jelszóval együtt) adja vissza a kliensnek – a `select` explicit felsorolása „fail-safe” mintát valósít meg: egy új mező hozzáadása a Prisma sémához alapértelmezetten **nem** jelenik meg automatikusan az API-válaszban, amíg valaki tudatosan hozzá nem adja a projekcióhoz.

## 7.7 Erőforrás-szintű jogosultságkezelés (`PermissionsModule`) – FR-5

A `PermissionsService` ([permissions.service.ts](../app/backend/src/permissions/permissions.service.ts)) valósítja meg az 5.3-ban bemutatott `PERMISSION` entitásra épülő hozzáférés-ellenőrzési logikát, három metódussal:

```typescript
async hasAccess(params: {
  userId: string; ownerId: string;
  resourceType: ResourceType; resourceId: string; required: AccessLevel;
}): Promise<boolean> {
  if (params.ownerId === params.userId) return true;
  const permission = await this.prisma.permission.findUnique({
    where: { resourceType_resourceId_userId: { ... } },
  });
  if (!permission) return false;
  return required === 'VIEW' || permission.accessLevel === 'EDIT';
}
```

Két tervezési döntés emelendő ki:

- **Tulajdonosi bypass**: a tulajdonos (`ownerId === userId`) mindig hozzáférést kap, explicit `PERMISSION`-bejegyzés nélkül is – ahogy azt az 5.3 alfejezet a `FOLDER`/`FILE` entitásoknál már rögzítette.
- **Jogosultsági hierarchia**: az `EDIT` szint implicit módon magában foglalja a `VIEW`-t (`required === 'VIEW' || permission.accessLevel === 'EDIT'`), így nem szükséges minden felhasználóhoz két külön bejegyzést tárolni.

A `grant`/`revoke` metódusok `upsert`/`deleteMany` műveletekkel kezelik a jogosultság adását és visszavonását, a résztvevő `resourceType`/`resourceId` polimorf pár mentén (5.3 alfejezet: „tervezési megjegyzés”).

> **Jelenlegi állapot vs. tervezett architektúra:** a 4.2 alfejezet komponensdiagramja a `PermissionsModule`-t guard-okként („PERM ... guard-ok”) ábrázolja, amelyekhez a `FoldersModule`/`FilesModule`/`MediaModule` kapcsolódik. A jelen fejezetben tárgyalt megvalósítási állapotban a `PermissionsModule` egyelőre **csak a `PermissionsService`-t exportálja** ([permissions.module.ts](../app/backend/src/permissions/permissions.module.ts)), önálló guard vagy kontroller nélkül – ez szándékos, mert a `hasAccess` ellenőrzés konkrét paraméterei (`resourceType`, `resourceId`, `required`) csak a 8. fejezetben megvalósításra kerülő Folders/Files kontrollerek útvonal-paramétereinek ismeretében értelmezhetők. A 8. fejezet feladata ezt a szolgáltatást vagy közvetlen service-hívásként, vagy egy erre épülő, request-specifikus `ResourcePermissionGuard` formájában bekötni a fájl-/mappaműveletekbe.

## 7.8 Biztonsági megfontolások összefoglalása (NFR-3)

A fejezetben bemutatott modulok együttesen az alábbi módon elégítik ki az NFR-3 („minden felhasználói adatot érintő végpont hitelesít és jogosultságot ellenőriz”) követelményt:

1. Jelszó soha nem kerül plaintext tárolásra vagy naplózásra (`bcrypt`, 12 rounds).
2. Refresh token soha nem kerül plaintext adatbázis-tárolásra (SHA-256 hash), és minden felhasználás után rotálódik.
3. Minden hitelesített kérésnél újra-ellenőrzésre kerül a fiók aktív állapota (nem csak a token aláírása/lejárata) – az admin általi letiltás azonnal érvényesül.
4. A szerepkör-alapú hozzáférés (`RolesGuard`) és az erőforrás-szintű hozzáférés (`PermissionsService`, 8. fejezetben bekötve) két különálló, egymást kiegészítő ellenőrzési réteget képez: az előbbi azt dönti el, *milyen típusú* műveletet végezhet a felhasználó (admin-e), az utóbbi azt, hogy *melyik konkrét erőforráshoz* fér hozzá.
5. A DTO-alapú bemeneti validáció (6.3 alfejezet, `ValidationPipe`) minden auth- és users-végponton kikényszerítve – sem a regisztráció, sem a szerepkör-módosítás nem fogad el deklarálatlan mezőket.

## 7.9 Következő lépés

A 8. fejezet (Fájl- és médiakezelés) építi be a most bemutatott `PermissionsService.hasAccess`-t a `FoldersModule`/`FilesModule` kontrollereibe, illetve a `UsersModule`-hoz hasonló mintát követve vezeti be a fájlműveletekhez szükséges DTO-kat és a `StorageService` absztrakciót (4. fejezet).
