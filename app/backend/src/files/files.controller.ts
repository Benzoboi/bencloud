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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { ResourceAccessGuard } from '../permissions/guards/resource-access.guard';
import { RequireAccess } from '../permissions/decorators/require-access.decorator';
import { buildContentDisposition } from '../common/content-disposition';
import { StorageService } from '../storage/storage.service';
import { FilesService } from './files.service';
import { UpdateFileDto } from './dto/update-file.dto';
import { ListFilesQueryDto } from './dto/list-files-query.dto';
import { CopyFileDto } from './dto/copy-file.dto';

@Controller()
@UseGuards(JwtAuthGuard, ResourceAccessGuard)
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly storage: StorageService,
  ) {}

  @Post('folders/:folderId/files')
  @RequireAccess({
    resourceType: 'FOLDER',
    required: 'EDIT',
    param: 'folderId',
  })
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('folderId') folderId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.filesService.upload(user, folderId, file);
  }

  // Statikus útvonalként a ':id'-t kezelő GET elé kell kerülnie (ugyanaz az
  // ok, mint a FoldersController 'root' útvonalánál, 8. fejezet).
  @Get('files')
  listMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListFilesQueryDto,
  ) {
    return this.filesService.listMine(user, query);
  }

  @Get('files/:id')
  @RequireAccess({ resourceType: 'FILE', required: 'VIEW' })
  findOne(@Param('id') id: string) {
    return this.filesService.findOne(id);
  }

  @Get('files/:id/details')
  @RequireAccess({ resourceType: 'FILE', required: 'VIEW' })
  details(@Param('id') id: string) {
    return this.filesService.getDetails(id);
  }

  @Get('files/:id/download')
  @RequireAccess({ resourceType: 'FILE', required: 'VIEW' })
  async download(@Param('id') id: string, @Res() res: Response): Promise<void> {
    const file = await this.filesService.findRawOrThrow(id);
    const fileSize = await this.storage.getSize(file.storageKey);
    res.writeHead(200, {
      'Content-Type': file.mimeType,
      'Content-Length': fileSize,
      'Content-Disposition': buildContentDisposition('attachment', file.name),
    });
    this.storage.createReadStream(file.storageKey).pipe(res);
  }

  @Patch('files/:id')
  @RequireAccess({ resourceType: 'FILE', required: 'EDIT' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateFileDto,
  ) {
    return this.filesService.update(user, id, dto);
  }

  @Post('files/:id/copy')
  @RequireAccess({ resourceType: 'FILE', required: 'VIEW' })
  copy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CopyFileDto,
  ) {
    return this.filesService.copy(user, id, dto.folderId);
  }

  /** Lomtárba helyezés (12.4 alfejezet) — a korábbi végleges törlést váltja fel. */
  @Delete('files/:id')
  @HttpCode(204)
  @RequireAccess({ resourceType: 'FILE', required: 'EDIT' })
  async trash(@Param('id') id: string): Promise<void> {
    await this.filesService.trash(id);
  }

  @Post('files/:id/restore')
  @HttpCode(204)
  @RequireAccess({ resourceType: 'FILE', required: 'EDIT' })
  async restore(@Param('id') id: string): Promise<void> {
    await this.filesService.restore(id);
  }

  @Delete('files/:id/permanent')
  @HttpCode(204)
  @RequireAccess({ resourceType: 'FILE', required: 'EDIT' })
  async purge(@Param('id') id: string): Promise<void> {
    await this.filesService.purge(id);
  }
}
