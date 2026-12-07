import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { FilesService } from './files.service';
import { FilesController } from './files.controller';
import { PermissionsModule } from '../permissions/permissions.module';
import { MediaModule } from '../media/media.module';
import { StorageService } from '../storage/storage.service';

// Összhangban a nginx.conf `client_max_body_size 200000M` beállításával (NFR-5
// melléke: nagy médiafájlok feltöltése) — egy UHD Blu-ray remux is elférjen
// alatta, ne csak egy tömörebb, "normál" méretű film.
const MAX_UPLOAD_BYTES = 200_000 * 1024 * 1024;

@Module({
  imports: [
    PermissionsModule,
    MediaModule,
    MulterModule.registerAsync({
      useFactory: (storage: StorageService) => ({
        storage: diskStorage({
          destination: storage.tempDir,
          filename: (_req, _file, callback) => callback(null, randomUUID()),
        }),
        limits: { fileSize: MAX_UPLOAD_BYTES },
      }),
      inject: [StorageService],
    }),
  ],
  controllers: [FilesController],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesModule {}
