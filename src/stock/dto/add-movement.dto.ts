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
  STOCK_MOVEMENT_TYPES,
  StockMovementType,
} from '../../common/stock/stock.constants';

export class AddStockMovementDto {
  @IsIn(STOCK_MOVEMENT_TYPES, { message: 'Geçersiz hareket tipi' })
  type!: StockMovementType;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Miktar sayı olmalıdır' })
  @Min(0.001, { message: 'Miktar 0’dan büyük olmalı' })
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
