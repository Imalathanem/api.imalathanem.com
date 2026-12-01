import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class TransferDto {
  @IsMongoId({ message: 'Çıkış hesabı seçin' })
  fromAccountId!: string;

  @IsMongoId({ message: 'Giriş hesabı seçin' })
  toAccountId!: string;

  /** kurus */
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Tutar 0’dan büyük olmalı' })
  amount!: number;

  @IsDateString()
  date!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}
