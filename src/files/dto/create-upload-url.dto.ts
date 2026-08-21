import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ALLOWED_CONTENT_TYPES,
  AllowedContentType,
  FILE_OWNER_ENTITIES,
  FileOwnerEntity,
  MAX_FILE_BYTES,
} from '../../common/file/file.constants';

export class CreateUploadUrlDto {
  @IsString()
  @IsNotEmpty({ message: 'Dosya adı zorunludur' })
  @MaxLength(255)
  name!: string;

  @IsIn(ALLOWED_CONTENT_TYPES, {
    message: 'Yalnızca JPEG, PNG, WEBP, HEIC ve PDF yüklenebilir',
  })
  contentType!: AllowedContentType;

  /** Beyan edilen boyut; gercek boyut yukleme sonrasi R2'den dogrulanir. */
  @Type(() => Number)
  @IsInt({ message: 'Dosya boyutu sayı olmalıdır' })
  @Min(1, { message: 'Boş dosya yüklenemez' })
  @Max(MAX_FILE_BYTES, { message: 'Dosya en fazla 15 MB olabilir' })
  size!: number;

  @IsIn(FILE_OWNER_ENTITIES, { message: 'Geçersiz kayıt türü' })
  ownerEntity!: FileOwnerEntity;

  @IsMongoId({ message: 'Geçersiz kayıt' })
  ownerId!: string;
}
