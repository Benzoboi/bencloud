import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from './pagination.dto';

export type SortField = 'name' | 'createdAt' | 'sizeBytes';
export type SortDirection = 'asc' | 'desc';

/**
 * Rendezhető, lapozott listázáshoz (12.7 alfejezet) — a fájlböngésző mappa- és
 * fájllistázó végpontjainak közös query-alapja. Mappáknak nincs `sizeBytes`
 * mezőjük; ha a kliens méret szerinti rendezést kér mappalistára, a szolgáltatás
 * név szerintire esik vissza (dokumentált egyszerűsítés, 12.7 alfejezet).
 */
export class BrowseQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['name', 'createdAt', 'sizeBytes'])
  sortBy: SortField = 'name';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDir: SortDirection = 'asc';
}
