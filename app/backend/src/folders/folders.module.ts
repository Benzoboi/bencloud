import { Module } from '@nestjs/common';
import { FoldersService } from './folders.service';
import { FoldersController } from './folders.controller';
import { PermissionsModule } from '../permissions/permissions.module';
import { MediaModule } from '../media/media.module';

@Module({
  imports: [PermissionsModule, MediaModule],
  controllers: [FoldersController],
  providers: [FoldersService],
  exports: [FoldersService],
})
export class FoldersModule {}
