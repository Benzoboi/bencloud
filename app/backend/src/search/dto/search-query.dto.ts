import { IsString, MinLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination.dto';

export class SearchQueryDto extends PaginationQueryDto {
  @IsString()
  @MinLength(1)
  q: string;
}
