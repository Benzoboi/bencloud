import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class SearchMetadataQueryDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  q: string;

  @IsIn(['movie', 'series'])
  kind: 'movie' | 'series';
}
