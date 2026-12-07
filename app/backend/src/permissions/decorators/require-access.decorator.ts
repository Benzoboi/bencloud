import { SetMetadata } from '@nestjs/common';
import { AccessLevel, ResourceType } from '../../../generated/prisma/enums';

export const RESOURCE_ACCESS_KEY = 'resourceAccess';

export interface ResourceAccessOptions {
  resourceType: ResourceType;
  required: AccessLevel;
  /** Az útvonal-paraméter neve, amely az erőforrás azonosítóját hordozza. Alapértelmezés: 'id'. */
  param?: string;
}

/**
 * A `ResourceAccessGuard`-nak szánt metaadat: melyik erőforrástípushoz,
 * milyen szintű jogosultságot követel meg a végpont, és melyik útvonal-
 * paraméterben található az erőforrás azonosítója.
 */
export const RequireAccess = (options: ResourceAccessOptions) =>
  SetMetadata(RESOURCE_ACCESS_KEY, options);
