import { IsIn, IsString, MinLength } from 'class-validator';

/** Megosztás felhasználónév VAGY e-mail cím alapján (FR-5, 12.2 alfejezet). */
export class GrantPermissionDto {
  @IsString()
  @MinLength(1)
  identifier: string;

  @IsIn(['VIEW', 'EDIT'])
  accessLevel: 'VIEW' | 'EDIT';
}
