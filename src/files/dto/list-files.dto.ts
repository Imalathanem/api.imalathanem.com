import { IsIn, IsMongoId } from 'class-validator';
import {
  FILE_OWNER_ENTITIES,
  FileOwnerEntity,
} from '../../common/file/file.constants';

export class ListFilesDto {
  @IsIn(FILE_OWNER_ENTITIES, { message: 'Geçersiz kayıt türü' })
  ownerEntity!: FileOwnerEntity;

  @IsMongoId({ message: 'Geçersiz kayıt' })
  ownerId!: string;
}
