import { IsIn } from 'class-validator';
import { Role } from '../../../generated/prisma/enums';

export class UpdateRoleDto {
  @IsIn(['ADMIN', 'USER'])
  role: Role;
}
