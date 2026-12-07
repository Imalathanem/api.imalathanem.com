import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CURRENCIES, Currency } from '../../common/customer/customer.constants';
import {
  INVOICE_DIRECTIONS,
  INVOICE_TYPES,
  INVOICE_UNITS,
  InvoiceDirection,
  InvoiceType,
  InvoiceUnit,
  VAT_RATES,
  VatRate,
} from '../../common/invoice/invoice.constants';

export class InvoiceLineDto {
  @IsOptional()
  @IsMongoId()
  productId?: string | null;

  @IsString()
  @MinLength(1, { message: 'Kalem açıklaması girin' })
  @MaxLength(300)
  description!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 }, { message: 'Miktar en fazla 6 ondalık' })
  @Min(0.001, { message: 'Miktar 0’dan büyük olmalı' })
  quantity!: number;

  @IsIn(INVOICE_UNITS, { message: 'Geçersiz birim' })
  unit!: InvoiceUnit;

  /** kurus */
  @Type(() => Number)
  @IsInt({ message: 'Birim fiyat kuruş cinsinden tam sayı olmalı' })
  @Min(0)
  unitPrice!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  discountRate!: number;

  @Type(() => Number)
  @IsIn(VAT_RATES, { message: 'KDV oranı 0, 1, 10 veya 20 olmalı' })
  vatRate!: VatRate;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  vatExemptionCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  withholdingCode?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  withholdingRate?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  specialBase?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  specialBaseCode?: string | null;
}

export class SaveInvoiceDto {
  @IsIn(INVOICE_DIRECTIONS)
  direction!: InvoiceDirection;

  @IsIn(INVOICE_TYPES, { message: 'Geçersiz fatura türü' })
  type!: InvoiceType;

  @IsMongoId({ message: 'Cari seçin' })
  customerId!: string;

  @IsDateString({}, { message: 'Fatura tarihi geçersiz' })
  issueDate!: string;

  @IsOptional()
  @IsDateString({}, { message: 'Vade tarihi geçersiz' })
  dueDate?: string | null;

  @IsIn(CURRENCIES)
  currency!: Currency;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate?: number | null;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines!: InvoiceLineDto[];

  @Type(() => Number)
  @IsInt()
  @Min(0)
  discountTotal!: number;

  @IsOptional()
  @IsMongoId()
  workOrderId?: string | null;

  @IsOptional()
  @IsMongoId()
  refInvoiceId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}
