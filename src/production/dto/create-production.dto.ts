import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  PRODUCTION_UNITS,
  ProductionUnit,
} from '../../common/production/production.constants';

export class CreateProductionDto {
  @IsString()
  @IsNotEmpty({ message: 'Ürün adı zorunludur' })
  @MaxLength(200)
  productName!: string;

  @Type(() => Number)
  @IsNumber({}, { message: 'Miktar sayı olmalıdır' })
  @Min(0.0001, { message: 'Miktar 0’dan büyük olmalı' })
  quantity!: number;

  @IsIn(PRODUCTION_UNITS, { message: 'Geçersiz birim' })
  unit!: ProductionUnit;

  @IsDateString({}, { message: 'Geçerli bir termin tarihi girin' })
  dueDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  assigneeName?: string | null;

  /** Bagli is emri. Verilirse kod is emrinden alinir ve durum senkronu acilir. */
  @IsOptional()
  @IsMongoId({ message: 'Geçersiz iş emri' })
  workOrderId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
