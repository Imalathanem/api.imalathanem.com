import { Type } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { STOCK_UNITS, StockUnit } from '../../common/stock/stock.constants';

export class CreateStockDto {
  @IsString()
  @IsNotEmpty({ message: 'Stok adı zorunludur' })
  @MinLength(2, { message: 'Stok adı en az 2 karakter olmalı' })
  @MaxLength(200)
  name!: string;

  @IsString()
  @IsNotEmpty({ message: 'Stok kodu (SKU) zorunludur' })
  @MaxLength(60)
  sku!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Miktar sayı olmalıdır' })
  @Min(0, { message: 'Miktar negatif olamaz' })
  quantity!: number;

  @IsIn(STOCK_UNITS, { message: 'Geçersiz birim' })
  unit!: StockUnit;

  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'Kritik seviye sayı olmalıdır' },
  )
  @Min(0, { message: 'Kritik seviye negatif olamaz' })
  minLevel!: number;

  @IsString()
  @IsNotEmpty({ message: 'Konum zorunludur' })
  @MaxLength(120)
  location!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
