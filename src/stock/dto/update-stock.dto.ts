import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { STOCK_UNITS, StockUnit } from '../../common/stock/stock.constants';
import { StockUnitPrices } from '../../common/stock/stock-unit-prices.utils';

/** Miktar burada değişmez: stok yalnızca hareket kaydıyla artar/azalır. */
export class UpdateStockDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Stok adı en az 2 karakter olmalı' })
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  sku?: string;

  @IsOptional()
  @IsIn(STOCK_UNITS, { message: 'Geçersiz birim' })
  unit?: StockUnit;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty({ message: 'En az bir birim seçin' })
  @ArrayUnique()
  @IsIn(STOCK_UNITS, { each: true, message: 'Geçersiz birim' })
  units?: StockUnit[];

  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'Kritik seviye sayı olmalıdır' },
  )
  @Min(0, { message: 'Kritik seviye negatif olamaz' })
  minLevel?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @IsOptional()
  @IsObject()
  unitPrices?: StockUnitPrices;
}
