import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateShipmentDto {
  /** Cari karttan secilen musteri. Verilirse unvan karttan alinir. */
  @IsOptional()
  @IsMongoId({ message: 'Geçersiz müşteri' })
  customerId?: string;

  /** customerId verilmediginde zorunlu. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  customerName?: string;

  @IsString()
  @IsNotEmpty({ message: 'Adres zorunludur' })
  @MaxLength(500)
  address!: string;

  @Type(() => Number)
  @IsInt({ message: 'Paket sayısı tam sayı olmalıdır' })
  @Min(1, { message: 'Paket sayısı en az 1 olmalı' })
  packageCount!: number;

  @IsDateString({}, { message: 'Geçerli bir termin tarihi girin' })
  dueDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  vehiclePlate?: string | null;

  @IsOptional()
  @IsMongoId({ message: 'Geçersiz şoför' })
  driverUserId?: string | null;

  @IsOptional()
  @IsMongoId({ message: 'Geçersiz iş emri' })
  workOrderId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
