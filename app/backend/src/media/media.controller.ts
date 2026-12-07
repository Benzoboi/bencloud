import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  NotFoundException,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { readFile } from 'fs/promises';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ResourceAccessGuard } from '../permissions/guards/resource-access.guard';
import { RequireAccess } from '../permissions/decorators/require-access.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { MediaService, type AudioTrackInfo } from './media.service';
import { srtToVtt } from './srt-to-vtt';

const RANGE_PATTERN = /^bytes=(\d*)-(\d*)$/;

/**
 * A `@Res()` haszálata miatt a kontroller ezeknél a végpontoknál teljes
 * mértékben átveszi a válasz kezelését (streamelés, egyedi fejlécek) —
 * a NestJS globális kivétel-kezelése ettől függetlenül a guard-ok és a
 * `findFileOrThrow` által dobott kivételeket is helyesen szerializálja.
 */
@Controller('media')
@UseGuards(JwtAuthGuard, ResourceAccessGuard)
export class MediaController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly media: MediaService,
  ) {}

  @Get(':fileId/stream')
  @RequireAccess({ resourceType: 'FILE', required: 'VIEW', param: 'fileId' })
  async stream(
    @Param('fileId') fileId: string,
    @Query('audioTrack') audioTrackRaw: string | undefined,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.findFileOrThrow(fileId);
    const audioIndex = this.parseAudioTrackIndex(audioTrackRaw);
    const storageKey = await this.media.resolveStreamSource(file, audioIndex);
    const fileSize = await this.storage.getSize(storageKey);

    if (!range) {
      res.writeHead(200, {
        'Content-Type': file.mimeType,
        'Content-Length': fileSize,
        'Accept-Ranges': 'bytes',
      });
      this.storage.createReadStream(storageKey).pipe(res);
      return;
    }

    const match = RANGE_PATTERN.exec(range);
    const start = match?.[1] ? parseInt(match[1], 10) : 0;
    const end = match?.[2] ? parseInt(match[2], 10) : fileSize - 1;

    if (
      !match ||
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start > end ||
      end >= fileSize
    ) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      res.end();
      return;
    }

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': file.mimeType,
    });
    this.storage.createReadStream(storageKey, { start, end }).pipe(res);
  }

  @Get(':fileId/thumbnail')
  @RequireAccess({ resourceType: 'FILE', required: 'VIEW', param: 'fileId' })
  async thumbnail(
    @Param('fileId') fileId: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.findFileOrThrow(fileId);
    if (!file.thumbnailKey) {
      throw new NotFoundException('Ehhez a fájlhoz nem érhető el miniatűr.');
    }
    res.writeHead(200, {
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, max-age=86400',
    });
    this.storage.createReadStream(file.thumbnailKey).pipe(res);
  }

  /**
   * A videólejátszó (9. fejezet, `VideoPlayer`) ezzel deríti ki lejátszás előtt,
   * van-e egynél több hangsáv, illetve van-e a videóhoz tartozó (azonos nevű,
   * `.srt`/`.vtt` kiterjesztésű, ugyanabban a mappában lévő) felirat. A
   * `playback` mező (13. fejezet) jelzi, lejátszható-e azonnal a
   * fájl a böngészőben — ha nem, a lejátszó ugyanezt a végpontot kérdezi le
   * ismételten (polling) az előkészítés végéig, hogy ne kelljen külön
   * végpontot bevezetni csak erre a célra.
   */
  @Get(':fileId/tracks')
  @RequireAccess({ resourceType: 'FILE', required: 'VIEW', param: 'fileId' })
  async tracks(@Param('fileId') fileId: string) {
    const file = await this.findFileOrThrow(fileId);
    const audio = (file.audioTracks as AudioTrackInfo[] | null) ?? [];
    const subtitles = await this.media.findSubtitleTracks(file);
    const playback = await this.media.getPlaybackStatus(file);
    return { audio, subtitles, playback };
  }

  /**
   * Egy felirat-fájlt (a videó *melletti*, önálló `File` rekordot) WebVTT
   * szövegként szolgál ki — SRT esetén futásidőben konvertálva (`srtToVtt`) —,
   * hogy a `<track kind="subtitles">` elem közvetlenül betölthesse.
   */
  @Get(':fileId/subtitle')
  @RequireAccess({ resourceType: 'FILE', required: 'VIEW', param: 'fileId' })
  async subtitle(
    @Param('fileId') fileId: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.findFileOrThrow(fileId);
    const raw = await readFile(
      this.storage.toAbsolutePath(file.storageKey),
      'utf-8',
    );
    const vtt = file.name.toLowerCase().endsWith('.vtt') ? raw : srtToVtt(raw);
    res.writeHead(200, { 'Content-Type': 'text/vtt; charset=utf-8' });
    res.end(vtt);
  }

  private parseAudioTrackIndex(raw: string | undefined): number | undefined {
    if (raw === undefined) {
      return undefined;
    }
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new BadRequestException('Érvénytelen audioTrack paraméter.');
    }
    return parsed;
  }

  private async findFileOrThrow(fileId: string) {
    const file = await this.prisma.file.findUnique({ where: { id: fileId } });
    if (!file) {
      throw new NotFoundException('A fájl nem található.');
    }
    return file;
  }
}
