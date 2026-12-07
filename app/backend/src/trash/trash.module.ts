import { Module } from '@nestjs/common';
import { TrashController } from './trash.controller';
import { FoldersModule } from '../folders/folders.module';
import { FilesModule } from '../files/files.module';

@Module({
  imports: [FoldersModule, FilesModule],
  controllers: [TrashController],
})
export class TrashModule {}
