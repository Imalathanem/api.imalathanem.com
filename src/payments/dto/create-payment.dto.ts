import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  PAYMENT_DIRECTIONS,
  PAYMENT_METHODS,
  PaymentDirection,
  PaymentMethod,
} from '../types/payment.types';

export class AllocationDto {
  @IsMongoId()
  invoiceId!: string;

  /** kurus */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount!: number;
}

export class CreatePaymentDto {
  @IsIn(PAYMENT_DIRECTIONS)
  direction!: PaymentDirection;

  @IsMongoId({ message: 'Cari seçin' })
  customerId!: string;

  @IsMongoId({ message: 'Kasa/banka hesabı seçin' })
  accountId!: string;

  @IsIn(PAYMENT_METHODS, { message: 'Geçersiz ödeme şekli' })
  method!: PaymentMethod;

  /** kurus */
  @Type(() => Number)
  @IsInt({ message: 'Tutar kuruş cinsinden tam sayı olmalı' })
  @Min(1, { message: 'Tutar 0’dan büyük olmalı' })
  amount!: number;

  @IsDateString()
  date!: string;

  /** Gonderilmezse otomatik dagitilir. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations?: AllocationDto[] | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
