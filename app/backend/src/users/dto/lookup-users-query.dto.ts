import { IsString, MinLength } from 'class-validator';

export class LookupUsersQueryDto {
  @IsString()
  @MinLength(2)
  q: string;
}
