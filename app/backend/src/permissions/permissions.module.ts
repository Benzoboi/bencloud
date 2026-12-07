import { Module } from '@nestjs/common';
import { PermissionsService } from './permissions.service';
import { PermissionsController } from './permissions.controller';
import { ResourceAccessGuard } from './guards/resource-access.guard';

@Module({
  controllers: [PermissionsController],
  providers: [PermissionsService, ResourceAccessGuard],
  exports: [PermissionsService, ResourceAccessGuard],
})
export class PermissionsModule {}
