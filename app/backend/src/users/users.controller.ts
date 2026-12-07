import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateActiveDto } from './dto/update-active.dto';
import { LookupUsersQueryDto } from './dto/lookup-users-query.dto';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.findMe(user.userId);
  }

  // Statikus útvonalként a ':id'-t kezelő PATCH-ek elé nem ütközik (azok más
  // HTTP-igére szólnak), de a jövőbeli GET(':id') elé mindenképp kerülnie kell —
  // ugyanaz az elv, mint a FoldersController 'root' útvonalánál (8. fejezet).
  @Get('lookup')
  lookup(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: LookupUsersQueryDto,
  ) {
    return this.usersService.lookup(query.q, user.userId);
  }

  @Get()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  findAll() {
    return this.usersService.findAll();
  }

  @Patch(':id/role')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  updateRole(@Param('id') id: string, @Body() dto: UpdateRoleDto) {
    return this.usersService.updateRole(id, dto.role);
  }

  @Patch(':id/active')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  updateActive(@Param('id') id: string, @Body() dto: UpdateActiveDto) {
    return this.usersService.updateActive(id, dto.isActive);
  }
}
