import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { StorageService } from '../storage/storage.service';
import { MediaLibraryService } from './media-library.service';
import { CreateLibraryDto } from './dto/create-library.dto';
import { UpdateLibraryDto } from './dto/update-library.dto';
import { RematchDto } from './dto/rematch.dto';
import { SearchMetadataQueryDto } from './dto/search-metadata-query.dto';
import { ListTitlesQueryDto } from './dto/list-titles-query.dto';

/**
 * A médiakönyvtár HTTP-felülete (10.5 alfejezet).
 *
 * A jogosultság-ellenőrzés itt tudatosan nem a `ResourceAccessGuard`-ra épül:
 * a könyvtár nem megosztható erőforrás, hanem a tulajdonos saját nézete a saját
 * mappája fölött, ezért a tulajdonosi ellenőrzést a szolgáltatásréteg végzi
 * (`assertOwnedLibrary`), egységesen minden végponton.
 */
@Controller()
@UseGuards(JwtAuthGuard)
export class MediaLibraryController {
  constructor(
    private readonly libraries: MediaLibraryService,
    private readonly storage: StorageService,
  ) {}

  /** A kliens ebből tudja, felajánlható-e egyáltalán a metaadat-funkció (NFR-2, opcionalitás). */
  @Get('metadata/status')
  metadataStatus() {
    return { available: this.libraries.isMetadataAvailable() };
  }

  @Get('metadata/search')
  search(@Query() query: SearchMetadataQueryDto) {
    return this.libraries.searchMetadata(query.q, query.kind);
  }

  @Post('libraries')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateLibraryDto,
  ) {
    return this.libraries.create(user, dto);
  }

  @Get('libraries')
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.libraries.listMine(user);
  }

  @Patch('libraries/:id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateLibraryDto,
  ) {
    return this.libraries.update(user, id, dto);
  }

  @Delete('libraries/:id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.libraries.remove(user, id);
  }

  @Post('libraries/:id/scan')
  @HttpCode(202)
  startScan(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.libraries.startScan(user, id);
  }

  @Get('libraries/:id/scan')
  scanStatus(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.libraries.getScanStatus(user, id);
  }

  @Get('libraries/:id/titles')
  listTitles(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query() query: ListTitlesQueryDto,
  ) {
    return this.libraries.listTitles(user, id, query);
  }

  /** A Filmek/Sorozatok oldal műfaj-szűrőjének lehetőséglistája (14. fejezet). */
  @Get('libraries/:id/genres')
  listGenres(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.libraries.listGenres(user, id);
  }

  @Get('media-titles/:id')
  getTitle(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.libraries.getTitle(user, id);
  }

  /**
   * A helyben gyorsítótárazott borító kiszolgálása. Az `<img>` elem nem tud
   * egyéni fejlécet küldeni, ezért a kliens az access tokent query-paraméterben
   * adja át — ugyanaz a minta, mint a miniatűröknél (`JwtStrategy`, 9. fejezet).
   */
  @Get('media-titles/:id/poster')
  async poster(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const posterKey = await this.libraries.getPosterKey(user, id);
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, max-age=86400',
    });
    this.storage.createReadStream(posterKey).pipe(res);
  }

  @Patch('media-titles/:id/match')
  rematch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RematchDto,
  ) {
    return this.libraries.rematch(user, id, dto.imdbId);
  }

  @Get('media-episodes/:id')
  episode(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.libraries.loadEpisodePlot(user, id);
  }
}
