import { IsOptional, IsUUID } from 'class-validator';

/** A cél szülőmappa a másolathoz; hiánya = a gyökérbe másolás (12.5 alfejezet). */
export class CopyFolderDto {
  @IsOptional()
  @IsUUID()
  parentId?: string | null;
}
