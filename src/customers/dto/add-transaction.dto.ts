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
  TRANSACTION_TYPES,
  TransactionType,
} from '../../common/customer/customer.constants';

export class AddTransactionDto {
  @IsIn(TRANSACTION_TYPES, { message: 'Geçersiz hareket tipi' })
  type!: TransactionType;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Tutar sayı olmalıdır' })
  @Min(0.01, { message: 'Tutar 0’dan büyük olmalı' })
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
