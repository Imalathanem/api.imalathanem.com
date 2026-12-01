import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { CURRENCIES, Currency } from '../../common/customer/customer.constants';
import {
  CASH_ACCOUNT_KINDS,
  CashAccountKind,
} from '../types/cash-account.types';

export class CreateCashAccountDto {
  @IsIn(CASH_ACCOUNT_KINDS, {
    message: 'Hesap türü kasa, banka veya POS olmalı',
  })
  kind!: CashAccountKind;

  @IsString()
  @MinLength(2, { message: 'Hesap adı girin' })
  @MaxLength(80)
  name!: string;

  @IsIn(CURRENCIES)
  currency!: Currency;

  @IsOptional()
  @Matches(/^TR\d{24}$/, { message: 'IBAN TR ile başlayan 26 karakter olmalı' })
  iban?: string | null;

  /** kurus */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  openingBalance?: number;
}
