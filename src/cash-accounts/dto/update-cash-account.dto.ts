import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateCashAccountDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Hesap adı girin' })
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @Matches(/^TR\d{24}$/, { message: 'IBAN TR ile başlayan 26 karakter olmalı' })
  iban?: string | null;
}
