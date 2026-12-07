import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { BrowseQueryDto } from '../../common/browse-query.dto';

export type FileTypeFilter = 'image' | 'video' | 'audio';

/**
 * A Galéria (/gallery) és Filmek (/movies) oldalak mappától független, teljes
 * könyvtárat átfogó listázásához (9. fejezet kiegészítés). A `q`, `takenFrom`
 * és `takenTo` mezők a kontextuális keresés (14. fejezet) részei: a Galéria
 * névtöredék és felvételi dátumtartomány szerint szűkíthető helyben, külön
 * keresőoldal nélkül.
 */
export class ListFilesQueryDto extends BrowseQueryDto {
  @IsOptional()
  @IsIn(['image', 'video', 'audio'])
  type?: FileTypeFilter;

  @IsOptional()
  @IsString()
  @MinLength(1)
  q?: string;

  /** ISO dátum (pl. "2024-07-01") — a felvételi időtartomány kezdete, a nap elejétől. */
  @IsOptional()
  @IsDateString()
  takenFrom?: string;

  /** ISO dátum — a felvételi időtartomány vége, a nap végéig. */
  @IsOptional()
  @IsDateString()
  takenTo?: string;
}
