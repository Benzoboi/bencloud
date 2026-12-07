import { IsOptional, IsString, MinLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination.dto';

/**
 * A Filmek/Sorozatok oldal (14. fejezet) kontextuális szűrői: cím-töredék és
 * pontos műfaj — mindkettő a szkennelt OMDb-metaadatból (10. fejezet)
 * származik, nem egy külön keresőoldalról.
 */
export class ListTitlesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  q?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  genre?: string;
}
