import { IsIn, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { MediaKind } from '../../../generated/prisma/enums';

export class CreateLibraryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;

  @IsIn(['MOVIE', 'SERIES'])
  kind: MediaKind;

  /** A könyvtár gyökérmappája — a szkennelés ez alatt keresi a videófájlokat. */
  @IsUUID()
  folderId: string;
}
