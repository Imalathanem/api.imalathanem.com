import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * Uretim adimi: birden fazla usta atanabilir, atama zorunlu degil.
 * Urun/miktar/birim/termin bu adimdan cikti — is emri duzenleme formunda.
 */
export class ImalatStepDto {
  @Transform(({ value }) => (Array.isArray(value) ? value : []))
  @IsOptional()
  @IsArray({ message: 'Usta listesi dizi olmalı' })
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsMongoId({ each: true, message: 'Geçersiz usta' })
  assigneeIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
