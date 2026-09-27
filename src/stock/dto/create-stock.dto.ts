import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNotEmpty,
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

  /** Stok takip birimi: quantity bu birimden sayilir. */
  @IsIn(STOCK_UNITS, { message: 'Geçersiz birim' })
  unit!: StockUnit;

  /** Urunun is emrinde secilebilecegi birimler; en az bir tane. */
  @IsArray()
  @ArrayNotEmpty({ message: 'En az bir birim seçin' })
  @ArrayUnique()
  @IsIn(STOCK_UNITS, { each: true, message: 'Geçersiz birim' })
  units!: StockUnit[];

  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'Kritik seviye sayı olmalıdır' },
  )
  @Min(0, { message: 'Kritik seviye negatif olamaz' })
  minLevel!: number;

  /** Raf/konum bilgi amacli: bos birakilip sonradan doldurulabilir. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @IsObject({ message: 'Birim fiyatları girin' })
  unitPrices!: StockUnitPrices;
}
