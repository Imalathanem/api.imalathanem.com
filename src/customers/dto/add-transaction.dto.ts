import { Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MANUAL_TRANSACTION_TYPES,
  ManualTransactionType,
} from '../../common/customer/customer.constants';

export class AddTransactionDto {
  @IsIn(MANUAL_TRANSACTION_TYPES, { message: 'Geçersiz hareket tipi' })
  type!: ManualTransactionType;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Tutar sayı olmalıdır' })
  @Min(0.01, { message: 'Tutar 0’dan büyük olmalı' })
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
