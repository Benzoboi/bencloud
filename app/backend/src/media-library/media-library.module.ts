import { Module } from '@nestjs/common';
import { MediaLibraryController } from './media-library.controller';
import { MediaLibraryService } from './media-library.service';
import { ScannerService } from './scanner.service';
import { OmdbClient } from './omdb.client';
import { PermissionsModule } from '../permissions/permissions.module';

/** Médiakönyvtár és külső metaadat-integráció (10. fejezet, megosztott mappákra kiterjesztve, 10.10 alfejezet). */
@Module({
  imports: [PermissionsModule],
  controllers: [MediaLibraryController],
  providers: [MediaLibraryService, ScannerService, OmdbClient],
  exports: [MediaLibraryService],
})
export class MediaLibraryModule {}
