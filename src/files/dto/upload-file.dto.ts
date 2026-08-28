import { IsIn, IsMongoId, IsOptional } from 'class-validator';
import {
  FILE_OWNER_ENTITIES,
  FILE_PURPOSES,
  FileOwnerEntity,
  FilePurpose,
} from '../../common/file/file.constants';

/** Cok parcali govdenin metin alanlari. Dosyanin kendisi `file` alaninda gelir. */
export class UploadFileDto {
  @IsIn(FILE_OWNER_ENTITIES, { message: 'Geçersiz kayıt türü' })
  ownerEntity!: FileOwnerEntity;

  @IsMongoId({ message: 'Geçersiz kayıt' })
  ownerId!: string;

  /** Olcu adimi ekleri icin `olcu`; verilmezse genel dosya. */
  @IsOptional()
  @IsIn(FILE_PURPOSES, { message: 'Geçersiz dosya amacı' })
  purpose?: FilePurpose;
}
