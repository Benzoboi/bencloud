import { Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { createReadStream, createWriteStream } from 'fs';
import { mkdir, rename, stat, unlink } from 'fs/promises';
import { dirname, extname, join, normalize, sep } from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { getRequiredEnv } from '../common/env';

export interface StreamRange {
  start: number;
  end: number;
}

export type StorageNamespace =
  | 'originals'
  | 'thumbnails'
  | 'tmp'
  | 'variants'
  /** A médiakönyvtár helyben gyorsítótárazott borítói (10. fejezet). */
  | 'posters';

/**
 * Fájlrendszeri absztrakció (NFR-7): a hívó kód sosem ismeri a tényleges
 * lemezes elérési utat, kizárólag opak `key`-eket kap/ad át. Ez teszi
 * lehetővé, hogy a tárolási backend (jelenleg: helyi lemez/Docker volume)
 * architekturális átalakítás nélkül objektumtárolóra legyen cserélhető
 * (lásd 4. fejezet).
 */
@Injectable()
export class StorageService implements OnModuleInit {
  readonly root: string;
  readonly tempDir: string;

  constructor() {
    this.root = getRequiredEnv('STORAGE_ROOT');
    this.tempDir = join(this.root, 'tmp');
  }

  async onModuleInit(): Promise<void> {
    await mkdir(this.root, { recursive: true });
    await mkdir(this.tempDir, { recursive: true });
    await mkdir(join(this.root, 'originals'), { recursive: true });
    await mkdir(join(this.root, 'thumbnails'), { recursive: true });
    // Gyorsítótárazott, adott hangsávra remux-olt videó-variánsok (MediaService, 9. fejezet kiegészítés).
    await mkdir(join(this.root, 'variants'), { recursive: true });
    // A médiakönyvtár külső API-ból letöltött, helyben tárolt borítói (10.3 alfejezet).
    await mkdir(join(this.root, 'posters'), { recursive: true });
  }

  /**
   * Ütközésmentes, kizárólag a szerver által generált tárolási kulcsot
   * állít elő — a felhasználó által megadott fájlnév sosem kerül
   * közvetlenül fájlrendszeri útvonalba (NFR-4: path traversal elleni
   * védelem, első védelmi réteg). A kiterjesztés megtartása kényelmi
   * szempontú (pl. lemezes hibakeresésnél felismerhető fájltípus), a
   * tényleges MIME-alapú kezelést a `MediaModule` végzi.
   */
  buildKey(
    originalName: string,
    namespace: StorageNamespace = 'originals',
  ): string {
    const rawExt = extname(originalName).toLowerCase();
    const safeExt = /^\.[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : '';
    return `${namespace}/${randomUUID()}${safeExt}`;
  }

  /**
   * Egy már lemezre írt (pl. Multer által, az ideiglenes mappába mentett)
   * fájlt "örökbe fogad": a tempDir-en belülről a végleges kulcs alá
   * mozgatja. Mivel a tempDir a tárolási gyökérrel azonos fájlrendszeren
   * (Docker volume-on) belül van, ez egy atomi `rename` — nincs szükség a
   * teljes fájl újra-stream-elésére.
   */
  async adopt(tempPath: string, key: string): Promise<number> {
    const destination = this.resolvePath(key);
    await mkdir(dirname(destination), { recursive: true });
    await rename(tempPath, destination);
    const stats = await stat(destination);
    return stats.size;
  }

  async write(key: string, source: Readable): Promise<number> {
    const destination = this.resolvePath(key);
    await mkdir(dirname(destination), { recursive: true });
    await pipeline(source, createWriteStream(destination));
    const stats = await stat(destination);
    return stats.size;
  }

  createReadStream(key: string, range?: StreamRange): Readable {
    const path = this.resolvePath(key);
    return range
      ? createReadStream(path, { start: range.start, end: range.end })
      : createReadStream(path);
  }

  async getSize(key: string): Promise<number> {
    const stats = await stat(this.resolvePath(key));
    return stats.size;
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.resolvePath(key));
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.resolvePath(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }

  /** A tárolási gyökérhez képesti abszolút útvonalat ad vissza — csak a modulon belüli (pl. MediaModule) ffmpeg/sharp hívásokhoz, sosem kerül a kliens felé. */
  toAbsolutePath(key: string): string {
    return this.resolvePath(key);
  }

  /**
   * A kulcsot kizárólag a `root` alá eső, normalizált útvonalra oldja fel;
   * ha a normalizált eredmény bármilyen módon ('..' szegmensek révén)
   * kilépne a gyökérből, a metódus dob. Ez a második, mélységi védelmi
   * réteg a NFR-4 ellen — a `buildKey` szerver-generált kulcsai mellett,
   * függetlenül attól, hogy a kulcs honnan érkezett.
   */
  private resolvePath(key: string): string {
    const normalizedRoot = normalize(this.root);
    const resolved = normalize(join(this.root, key));
    if (
      resolved !== normalizedRoot &&
      !resolved.startsWith(normalizedRoot + sep)
    ) {
      throw new Error('Érvénytelen tárolási kulcs.');
    }
    return resolved;
  }
}
