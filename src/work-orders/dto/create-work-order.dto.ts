import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  WORK_ORDER_UNITS,
  WorkOrderUnit,
} from '../../common/work-order/work-order.constants';

export class CreateWorkOrderDto {
  @IsString()
  @IsNotEmpty({ message: 'Müşteri adı zorunludur' })
  @MaxLength(200)
  customerName!: string;

  @IsString()
  @IsNotEmpty({ message: 'Ürün adı zorunludur' })
  @MaxLength(200)
  productName!: string;

  @Type(() => Number)
  @IsNumber({}, { message: 'Miktar sayı olmalıdır' })
  @Min(0.0001, { message: 'Miktar 0’dan büyük olmalı' })
  quantity!: number;

  @IsIn(WORK_ORDER_UNITS, { message: 'Geçersiz birim' })
  unit!: WorkOrderUnit;

  @IsDateString({}, { message: 'Geçerli bir termin tarihi girin' })
  dueDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  assigneeName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
