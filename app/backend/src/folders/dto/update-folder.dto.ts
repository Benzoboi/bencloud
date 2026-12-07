import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { FOLDER_COLORS } from '../folder-colors';

/**
 * `parentId` három állapotot különböztet meg: a mező hiánya (nincs mozgatás),
 * `null` (áthelyezés a gyökérbe), illetve egy konkrét mappa-azonosító
 * (áthelyezés oda). A `class-validator` `@IsOptional()` a `null` és az
 * `undefined` értéket egyaránt kihagyja az ellenőrzésből, így a szolgáltatás-
 * rétegben a `dto.parentId !== undefined` feltétel különbözteti meg a "nincs
 * mozgatás" esetet a másik kettőtől. A `color` mezőnél (12.6 alfejezet)
 * ugyanez a minta: hiány = nincs változtatás, `null` = szín eltávolítása.
 */
export class UpdateFolderDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @IsOptional()
  @IsIn(FOLDER_COLORS)
  color?: (typeof FOLDER_COLORS)[number] | null;
}
