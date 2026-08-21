import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateShipmentDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Adres en az 2 karakter olmalı' })
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Paket sayısı tam sayı olmalıdır' })
  @Min(1, { message: 'Paket sayısı en az 1 olmalı' })
  packageCount?: number;

  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir termin tarihi girin' })
  dueDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  vehiclePlate?: string | null;

  @IsOptional()
  @IsMongoId({ message: 'Geçersiz şoför' })
  driverUserId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
