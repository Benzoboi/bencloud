-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('MOVIE', 'SERIES');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'MANUAL');

-- CreateTable
CREATE TABLE "MediaLibrary" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "folderId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "lastScanAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaLibrary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaTitle" (
    "id" TEXT NOT NULL,
    "libraryId" TEXT NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "fileId" TEXT,
    "imdbId" TEXT,
    "title" TEXT NOT NULL,
    "parsedTitle" TEXT NOT NULL,
    "year" TEXT,
    "plot" TEXT,
    "genres" TEXT[],
    "director" TEXT,
    "actors" TEXT,
    "runtime" TEXT,
    "imdbRating" DOUBLE PRECISION,
    "posterKey" TEXT,
    "matchStatus" "MatchStatus" NOT NULL DEFAULT 'UNMATCHED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaTitle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaEpisode" (
    "id" TEXT NOT NULL,
    "titleId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "episode" INTEGER NOT NULL,
    "name" TEXT,
    "plot" TEXT,
    "airDate" TEXT,
    "imdbRating" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaEpisode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MediaLibrary_ownerId_idx" ON "MediaLibrary"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaLibrary_ownerId_folderId_key" ON "MediaLibrary"("ownerId", "folderId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaTitle_fileId_key" ON "MediaTitle"("fileId");

-- CreateIndex
CREATE INDEX "MediaTitle_libraryId_idx" ON "MediaTitle"("libraryId");

-- CreateIndex
CREATE INDEX "MediaTitle_imdbId_idx" ON "MediaTitle"("imdbId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaEpisode_fileId_key" ON "MediaEpisode"("fileId");

-- CreateIndex
CREATE INDEX "MediaEpisode_titleId_idx" ON "MediaEpisode"("titleId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaEpisode_titleId_season_episode_key" ON "MediaEpisode"("titleId", "season", "episode");

-- AddForeignKey
ALTER TABLE "MediaLibrary" ADD CONSTRAINT "MediaLibrary_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLibrary" ADD CONSTRAINT "MediaLibrary_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaTitle" ADD CONSTRAINT "MediaTitle_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "MediaLibrary"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaTitle" ADD CONSTRAINT "MediaTitle_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaEpisode" ADD CONSTRAINT "MediaEpisode_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "MediaTitle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaEpisode" ADD CONSTRAINT "MediaEpisode_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE CASCADE ON UPDATE CASCADE;
