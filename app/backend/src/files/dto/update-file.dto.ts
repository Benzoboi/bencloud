import {
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateFileDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  /** Fájlok nem élhetnek mappa nélkül (5. fejezet, FILE.folderId kötelező), ezért — a mappákkal ellentétben — itt nincs "gyökérbe mozgatás" (`null`) eset. */
  @IsOptional()
  @IsUUID()
  folderId?: string;
}
