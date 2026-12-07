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
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { ResourceAccessGuard } from '../permissions/guards/resource-access.guard';
import { RequireAccess } from '../permissions/decorators/require-access.decorator';
import { BrowseQueryDto } from '../common/browse-query.dto';
import { FoldersService } from './folders.service';
import { CreateFolderDto } from './dto/create-folder.dto';
import { UpdateFolderDto } from './dto/update-folder.dto';
import { CopyFolderDto } from './dto/copy-folder.dto';

@Controller('folders')
@UseGuards(JwtAuthGuard, ResourceAccessGuard)
export class FoldersController {
  constructor(private readonly foldersService: FoldersService) {}

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateFolderDto) {
    return this.foldersService.create(user, dto);
  }

  // Statikus útvonalként a ':id'-t kezelő GET elé kell kerülnie, különben a
  // 'root' szegmenst a router mappa-azonosítóként próbálná értelmezni.
  @Get('root')
  listRoot(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: BrowseQueryDto,
  ) {
    return this.foldersService.listRoot(user, query);
  }

  @Get(':id')
  @RequireAccess({ resourceType: 'FOLDER', required: 'VIEW' })
  findOne(@Param('id') id: string) {
    return this.foldersService.findByIdOrThrow(id);
  }

  @Get(':id/details')
  @RequireAccess({ resourceType: 'FOLDER', required: 'VIEW' })
  details(@Param('id') id: string) {
    return this.foldersService.getDetails(id);
  }

  @Get(':id/contents')
  @RequireAccess({ resourceType: 'FOLDER', required: 'VIEW' })
  contents(@Param('id') id: string, @Query() query: BrowseQueryDto) {
    return this.foldersService.listContents(id, query);
  }

  @Patch(':id')
  @RequireAccess({ resourceType: 'FOLDER', required: 'EDIT' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateFolderDto,
  ) {
    return this.foldersService.update(user, id, dto);
  }

  @Post(':id/copy')
  @RequireAccess({ resourceType: 'FOLDER', required: 'VIEW' })
  copy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CopyFolderDto,
  ) {
    return this.foldersService.copy(user, id, dto.parentId ?? null);
  }

  /** Lomtárba helyezés (12.4 alfejezet) — a korábbi végleges törlést váltja fel. */
  @Delete(':id')
  @HttpCode(204)
  @RequireAccess({ resourceType: 'FOLDER', required: 'EDIT' })
  async trash(@Param('id') id: string) {
    await this.foldersService.trash(id);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequireAccess({ resourceType: 'FOLDER', required: 'EDIT' })
  async restore(@Param('id') id: string) {
    await this.foldersService.restore(id);
  }

  @Delete(':id/permanent')
  @HttpCode(204)
  @RequireAccess({ resourceType: 'FOLDER', required: 'EDIT' })
  async purge(@Param('id') id: string) {
    await this.foldersService.purge(id);
  }
}
