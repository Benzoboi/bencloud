import { IsUUID } from 'class-validator';

/** A cél mappa a másolathoz (12.5 alfejezet) — fájl, ellentétben a mappával, sosem élhet mappa nélkül. */
export class CopyFileDto {
  @IsUUID()
  folderId: string;
}
