import { Controller, Delete, Get, HttpCode, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { FoldersService } from '../folders/folders.service';
import { FilesService } from '../files/files.service';

/**
 * A lomtár áttekintő nézete (12.4 alfejezet). Az egyes elemek visszaállítása és
 * végleges törlése a saját erőforrás-végpontokon (`POST files/:id/restore`,
 * `DELETE folders/:id/permanent` stb.) történik, a megszokott
 * `@RequireAccess`-guardolt úton — ez a kontroller csak az összesített listát
 * és a "lomtár ürítése" tömeges műveletet adja.
 *
 * A `listTrash` lekérdezés a hívó `userId`-jára szűr, így az "ürítés" által
 * meghívott `purge()` hívások biztosan csak a saját elemeit érintik, külön,
 * erőforrásonkénti jogosultság-ellenőrzés nélkül is — a tulajdonjog már itt,
 * a listázás szintjén garantált.
 */
@Controller('trash')
@UseGuards(JwtAuthGuard)
export class TrashController {
  constructor(
    private readonly foldersService: FoldersService,
    private readonly filesService: FilesService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.foldersService.listTrash(user.userId);
  }

  @Delete()
  @HttpCode(204)
  async empty(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    const { folders, files } = await this.foldersService.listTrash(user.userId);
    await Promise.all([
      ...folders.map((folder) => this.foldersService.purge(folder.id)),
      ...files.map((file) => this.filesService.purge(file.id)),
    ]);
  }
}
