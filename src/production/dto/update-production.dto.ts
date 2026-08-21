import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  PRODUCTION_UNITS,
  ProductionUnit,
} from '../../common/production/production.constants';

export class UpdateProductionDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Ürün adı en az 2 karakter olmalı' })
  @MaxLength(200)
  productName?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Miktar sayı olmalıdır' })
  @Min(0.0001, { message: 'Miktar 0’dan büyük olmalı' })
  quantity?: number;

  @IsOptional()
  @IsIn(PRODUCTION_UNITS, { message: 'Geçersiz birim' })
  unit?: ProductionUnit;

  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir termin tarihi girin' })
  dueDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  assigneeName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
