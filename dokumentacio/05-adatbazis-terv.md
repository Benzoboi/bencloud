# 5. Adatbázis-terv

## 5.1 Technológiaválasztás

Az adatbázis-kezelő rendszer **PostgreSQL**, az ORM réteg **Prisma**. Az indoklás:

- A rendszer erősen kapcsolt, relációs adatokat kezel (felhasználó → mappa → fájl hierarchia, jogosultsági kapcsolatok), amihez egy relációs adatbázis natív idegenkulcs- és tranzakció-kezelése illeszkedik jobban, mint egy dokumentum-orientált (NoSQL) megoldás.
- A Prisma deklaratív séma-fájlból (`schema.prisma`) generál típusbiztos klienst és verziózott migrációkat, ami a dokumentáció (jelen fejezet) és a tényleges adatbázis-séma közötti szinkronban tartást megkönnyíti – a `schema.prisma` fájl önmagában is olvasható, naprakész dokumentációként szolgál.
- Az 2. fejezetben bemutatott Immich projekt szintén PostgreSQL-t használ, ami igazolja a választás iparági relevanciáját otthoni szerver kontextusban is.

## 5.2 ER-diagram

Forrás: [diagrams/er-diagram.mmd](diagrams/er-diagram.mmd)

```mermaid
erDiagram
    USER ||--o{ FOLDER : "birtokol"
    USER ||--o{ FILE : "birtokol"
    USER ||--o{ PERMISSION : "kap (grantee)"
    USER ||--o{ SHARE_LINK : "hoz létre"
    USER ||--o{ REFRESH_TOKEN : "rendelkezik"
    FOLDER ||--o{ FOLDER : "al-mappa (self-relation)"
    FOLDER ||--o{ FILE : "tartalmaz"
    FOLDER ||--o{ PERMISSION : "erőforrás (resourceType=FOLDER)"
    FILE ||--o{ PERMISSION : "erőforrás (resourceType=FILE)"
    FOLDER ||--o{ SHARE_LINK : "erőforrás"
    FILE ||--o{ SHARE_LINK : "erőforrás"

    USER {
        string id PK
        string email UK
        string username UK
        string passwordHash
        string role "ADMIN | USER"
        boolean isActive "admin általi letiltáshoz, FR-7"
        datetime createdAt
        datetime updatedAt
    }
    FOLDER {
        string id PK
        string name
        string parentId FK "nullable - null = gyökér"
        string ownerId FK
        datetime createdAt
        datetime updatedAt
    }
    FILE {
        string id PK
        string name
        string folderId FK
        string ownerId FK
        string mimeType
        bigint sizeBytes
        string storageKey UK
        string thumbnailKey "nullable"
        datetime createdAt
        datetime updatedAt
    }
    PERMISSION {
        string id PK
        string resourceType "FILE | FOLDER"
        string resourceId
        string userId FK "grantee"
        string accessLevel "VIEW | EDIT"
        datetime createdAt
    }
    SHARE_LINK {
        string id PK
        string token UK
        string resourceType "FILE | FOLDER"
        string resourceId
        string createdById FK
        string passwordHash "nullable"
        datetime expiresAt "nullable"
        string accessLevel "VIEW | EDIT"
        datetime createdAt
    }
    REFRESH_TOKEN {
        string id PK
        string userId FK
        string tokenHash
        boolean revoked
        datetime expiresAt
        datetime createdAt
    }
```

## 5.3 Entitások részletezése

### USER
A rendszer felhasználóit reprezentálja. A `role` mező (`ADMIN`/`USER`) enum, amely a NestJS oldalon a `RolesGuard` alapját képezi. A `passwordHash` mezőben kizárólag `bcrypt`-tel hash-elt jelszó kerül tárolásra – a nyers jelszó a rendszer egyetlen pontján sem kerül perzisztálásra (lásd 7. fejezet, NFR-3 kapcsán). Az `isActive` mező teszi lehetővé, hogy az admin egy fiókot letiltson (FR-7) anélkül, hogy a hozzá tartozó adatokat (fájlok, mappák) törölni kellene; letiltott fiókkal bejelentkezni és tokent frissíteni sem lehet.

### FOLDER
Önhivatkozó (self-relation) fa-struktúra a `parentId` mezőn keresztül; `parentId = NULL` jelöli a felhasználó gyökérmappáját. Minden mappának van tulajdonosa (`ownerId`); a tulajdonos alapértelmezetten teljes (EDIT) jogosultsággal rendelkezik saját mappájához, további jogosultságok a `PERMISSION` táblán keresztül adhatók másoknak.

### FILE
A tényleges bináris tartalomra a `storageKey` mezőn keresztül hivatkozik – ez a kulcs a `StorageService` absztrakció (4. fejezet) számára értelmezhető azonosító, **nem** feltétlenül egyezik meg a fájl megjelenített nevével (`name`), elkerülve ezzel az azonos nevű fájlok közötti fájlrendszer-szintű ütközést. A `thumbnailKey` nullable – csak akkor töltődik ki, ha a `MediaModule` sikeresen generált előnézeti képet.

### PERMISSION
Explicit, mappánként/fájlonként adott jogosultság egy adott felhasználó (`userId`, azaz a *grantee*) számára. A `resourceType` + `resourceId` pár polimorf hivatkozást valósít meg (nincs önálló idegenkulcs-kényszer sem a `FILE`, sem a `FOLDER` táblára – az érvényesség alkalmazásszinten, a service rétegben kerül ellenőrzésre). Az `accessLevel` értéke `VIEW` (csak megtekintés/letöltés) vagy `EDIT` (módosítás, törlés, további megosztás).

> **Tervezési megjegyzés:** a polimorf `resourceType`/`resourceId` pár helyett alternatíva lett volna két külön tábla (`FolderPermission`, `FilePermission`). A közös `PERMISSION` táblát azért választottuk, mert a jogosultság-ellenőrzési logika (a `PermissionsModule` guard-jai) így egyetlen, egységes lekérdezési mintát használhat mindkét erőforrástípusra, ami a 4. fejezetben leírt keresztmetszeti guard-újrafelhasználást egyszerűsíti.

### SHARE_LINK
*A nyilvános megosztási linkhez (FR-6) tervezett tábla. Mivel a funkció végül nem készült el (12.11), a tábla a sémában előkészítve maradt, de a rendszer jelenleg nem használja.* Hitelesítés nélküli, tokenes hozzáférést biztosítana egy erőforráshoz. A `token` kriptográfiailag véletlenszerű, URL-safe string (pl. `crypto.randomBytes(32).toString('base64url')`), amelyet **nem** az adatbázis auto-increment azonosítója helyettesít, hogy a link ne legyen kitalálható/enumerálható.

### REFRESH_TOKEN
A JWT refresh tokenek hash-elt formában (nem plain text) kerülnek tárolásra, hogy adatbázis-kompromittálódás esetén se legyenek közvetlenül felhasználhatók. A `revoked` mező teszi lehetővé a kijelentkezéskor vagy jelszóváltáskor történő azonnali érvénytelenítést (a JWT-k önmagukban statelessek lennének, ez a tábla vezeti be a szükséges állapotot a visszavonhatósághoz).

## 5.4 Prisma séma (tervezet)

A séma a fenti ER-modell közvetlen leképezése; a tényleges `schema.prisma` fájl a 6. fejezetben (backend-scaffold) kerül létrehozásra és verziózásra.

```prisma
enum Role {
  ADMIN
  USER
}

enum ResourceType {
  FILE
  FOLDER
}

enum AccessLevel {
  VIEW
  EDIT
}

model User {
  id            String    @id @default(uuid())
  email         String    @unique
  username      String    @unique
  passwordHash  String
  role          Role      @default(USER)
  isActive      Boolean   @default(true)
  folders       Folder[]
  files         File[]
  permissions   Permission[]
  shareLinks    ShareLink[]
  refreshTokens RefreshToken[]
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
}

model Folder {
  id        String   @id @default(uuid())
  name      String
  parentId  String?
  parent    Folder?  @relation("FolderTree", fields: [parentId], references: [id])
  children  Folder[] @relation("FolderTree")
  ownerId   String
  owner     User     @relation(fields: [ownerId], references: [id])
  files     File[]
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}

model File {
  id            String   @id @default(uuid())
  name          String
  folderId      String
  folder        Folder   @relation(fields: [folderId], references: [id])
  ownerId       String
  owner         User     @relation(fields: [ownerId], references: [id])
  mimeType      String
  sizeBytes     BigInt
  storageKey    String   @unique
  thumbnailKey  String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
}

model Permission {
  id           String       @id @default(uuid())
  resourceType ResourceType
  resourceId   String
  userId       String
  user         User         @relation(fields: [userId], references: [id])
  accessLevel  AccessLevel
  createdAt    DateTime     @default(now())

  @@unique([resourceType, resourceId, userId])
}

model ShareLink {
  id           String       @id @default(uuid())
  token        String       @unique
  resourceType ResourceType
  resourceId   String
  createdById  String
  createdBy    User         @relation(fields: [createdById], references: [id])
  passwordHash String?
  expiresAt    DateTime?
  accessLevel  AccessLevel
  createdAt    DateTime     @default(now())
}

model RefreshToken {
  id        String   @id @default(uuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id])
  tokenHash String
  revoked   Boolean  @default(false)
  expiresAt DateTime
  createdAt DateTime @default(now())
}
```

## 5.5 Indexelési megfontolások

- `File.folderId` és `Folder.parentId` – gyakori lekérdezés („adott mappa tartalmának listázása”), ezért a séma kifejezett indexet definiál rájuk (`@@index`): PostgreSQL alatt a Prisma az idegen kulcsokra magától nem hoz létre indexet.
- `Permission` egyedi összetett index (`resourceType, resourceId, userId`) – egyrészt megakadályozza egy felhasználóhoz tartozó duplikált jogosultság-bejegyzést, másrészt ez a natív index szolgálja ki a leggyakoribb guard-lekérdezést („van-e ennek a felhasználónak jogosultsága ehhez az erőforráshoz”).
- `ShareLink.token` és `File.storageKey` egyedi index – a token, illetve a tárolási kulcs alapján egyetlen indexkereséssel (B-fában, logaritmikus időben) megtalálható a rekord (token → erőforrás feloldás, illetve storageKey → fizikai fájl feloldás).

A fenti séma a projekt induló terve. A végleges sémában a `File` modell a hangsávok (`audioTracks`), a lomtár (`deletedAt`) és a felvételi idő (`takenAt`) mezőjével, a `Folder` a lomtár (`deletedAt`) és a mappaszín (`color`) mezőjével bővült, a médiakönyvtárhoz pedig három új modell (`MediaLibrary`, `MediaTitle`, `MediaEpisode`) került be (8., 10., 12. és 14. fejezet).
