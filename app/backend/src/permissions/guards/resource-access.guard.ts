import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../../auth/strategies/jwt.strategy';
import { PermissionsService } from '../permissions.service';
import {
  RESOURCE_ACCESS_KEY,
  ResourceAccessOptions,
} from '../decorators/require-access.decorator';

/**
 * A 7. fejezetben (7.7 alfejezet) jelzett hiányt pótolja: a `PermissionsService`
 * hozzáférés-eldöntését egy általános célú, deklaratív guard-dá alakítja, amelyet a
 * Folders/Files/Media kontrollerek a `@RequireAccess(...)` dekorátorral vehetnek
 * igénybe — ahogy azt a 4. fejezet komponensdiagramja eredetileg is tervezte.
 *
 * A guard feltételezi, hogy a `JwtAuthGuard` már lefutott és beállította a
 * `request.user`-t (ugyanaz a sorrendi függőség, mint a `RolesGuard`-nál). A
 * tényleges eldöntést (tulajdonos / közvetlen megosztás / örökölt megosztás,
 * 12.1 alfejezet) teljes egészében a `PermissionsService`-re bízza — a guard
 * csak az URL-paraméterből kiolvassa az erőforrás-azonosítót.
 */
@Injectable()
export class ResourceAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: PermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<
      ResourceAccessOptions | undefined
    >(RESOURCE_ACCESS_KEY, [context.getHandler(), context.getClass()]);
    if (!options) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request & { user: AuthenticatedUser }>();
    const rawParam = request.params[options.param ?? 'id'];
    const resourceId = Array.isArray(rawParam) ? rawParam[0] : rawParam;
    if (!resourceId) {
      throw new NotFoundException('Az erőforrás azonosítója hiányzik.');
    }

    const allowed =
      options.resourceType === 'FOLDER'
        ? await this.permissions.hasFolderAccess(
            request.user.userId,
            resourceId,
            options.required,
          )
        : await this.permissions.hasFileAccess(
            request.user.userId,
            resourceId,
            options.required,
          );
    if (!allowed) {
      throw new ForbiddenException(
        'Nincs jogosultságod ehhez az erőforráshoz.',
      );
    }
    return true;
  }
}
