import { Type } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DISCOUNT_TYPES,
  DiscountType,
} from '../../../common/work-order/quote.utils';
import { STOCK_UNITS, StockUnit } from '../../../common/stock/stock.constants';

export class OlcuLineDto {
  @IsOptional()
  @IsString()
  productId?: string | null;

  @IsString()
  @IsNotEmpty({ message: 'Ürün adı zorunludur' })
  @MaxLength(200)
  productName!: string;

  @IsIn(STOCK_UNITS, { message: 'Geçersiz birim' })
  unit!: StockUnit;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'En sayı olmalıdır' })
  @Min(0)
  width?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Boy/uzunluk sayı olmalıdır' })
  @Min(0)
  length?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Miktar sayı olmalıdır' })
  @Min(0)
  quantity?: number | null;

  /** Olcu adiminda opsiyonel; teklif kaleminde zorunluluk serviste aranir. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Birim fiyat sayı olmalıdır' })
  @Min(0, { message: 'Birim fiyat negatif olamaz' })
  unitPrice?: number | null;

  /** Yalnizca teklif kaleminde kullanilir. */
  @IsOptional()
  @IsIn(DISCOUNT_TYPES, { message: 'Geçersiz iskonto türü' })
  discountType?: DiscountType | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'İskonto sayı olmalıdır' })
  @Min(0, { message: 'İskonto negatif olamaz' })
  discountValue?: number | null;
}
