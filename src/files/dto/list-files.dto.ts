import { IsIn, IsMongoId, IsOptional } from 'class-validator';
import {
  FILE_LIST_PURPOSES,
  FILE_OWNER_ENTITIES,
  FileListPurpose,
  FileOwnerEntity,
} from '../../common/file/file.constants';

export class ListFilesDto {
  @IsIn(FILE_OWNER_ENTITIES, { message: 'Geçersiz kayıt türü' })
  ownerEntity!: FileOwnerEntity;

  @IsMongoId({ message: 'Geçersiz kayıt' })
  ownerId!: string;

  /** Verilmezse tum ekler. `untagged` yalnizca amacsiz (genel) kayitlar. */
  @IsOptional()
  @IsIn(FILE_LIST_PURPOSES, { message: 'Geçersiz dosya amacı' })
  purpose?: FileListPurpose;
}
