import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { StorageModule } from './storage/storage.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { PermissionsModule } from './permissions/permissions.module';
import { FoldersModule } from './folders/folders.module';
import { FilesModule } from './files/files.module';
import { MediaModule } from './media/media.module';
import { MediaLibraryModule } from './media-library/media-library.module';
import { TrashModule } from './trash/trash.module';
import { SearchModule } from './search/search.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    StorageModule,
    AuthModule,
    UsersModule,
    PermissionsModule,
    FoldersModule,
    FilesModule,
    MediaModule,
    MediaLibraryModule,
    TrashModule,
    SearchModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
