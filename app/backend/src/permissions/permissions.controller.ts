import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { PermissionsService } from './permissions.service';
import { GrantPermissionDto } from './dto/grant-permission.dto';

/**
 * A megosztás kezelőfelülete (FR-5, 12.2 alfejezet).
 *
 * Tudatosan NEM a `ResourceAccessGuard`/`@RequireAccess`-t használja: az a
 * VIEW/EDIT jogosultsággal rendelkező társ-szerkesztőket is beengedné, a
 * megosztások kezelése viszont — ki lát rá és ki szerkesztheti a fájlt —
 * kizárólag a tulajdonos döntése lehet. Ezt az ellenőrzést maga a
 * `PermissionsService` végzi minden metódusában.
 */
@Controller()
@UseGuards(JwtAuthGuard)
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @Get('shared-with-me')
  sharedWithMe(@CurrentUser() user: AuthenticatedUser) {
    return this.permissions.listSharedWithMe(user.userId);
  }

  @Get('files/:id/permissions')
  listFilePermissions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.permissions.listGrants(user.userId, 'FILE', id);
  }

  @Post('files/:id/permissions')
  grantFilePermission(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: GrantPermissionDto,
  ) {
    return this.permissions.grant(
      user.userId,
      'FILE',
      id,
      dto.identifier,
      dto.accessLevel,
    );
  }

  @Delete('files/:id/permissions/:userId')
  revokeFilePermission(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
  ) {
    return this.permissions.revoke(user.userId, 'FILE', id, targetUserId);
  }

  @Get('folders/:id/permissions')
  listFolderPermissions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.permissions.listGrants(user.userId, 'FOLDER', id);
  }

  @Post('folders/:id/permissions')
  grantFolderPermission(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: GrantPermissionDto,
  ) {
    return this.permissions.grant(
      user.userId,
      'FOLDER',
      id,
      dto.identifier,
      dto.accessLevel,
    );
  }

  @Delete('folders/:id/permissions/:userId')
  revokeFolderPermission(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
  ) {
    return this.permissions.revoke(user.userId, 'FOLDER', id, targetUserId);
  }
}
