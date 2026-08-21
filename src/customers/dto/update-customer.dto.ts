import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  CUSTOMER_TYPES,
  CustomerType,
} from '../../common/customer/customer.constants';

export class UpdateCustomerDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Unvan en az 2 karakter olmalı' })
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsIn(CUSTOMER_TYPES, { message: 'Geçersiz cari tipi' })
  type?: CustomerType;

  @IsOptional()
  @IsString()
  @MinLength(10, { message: 'Telefon gerekli' })
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Şehir gerekli' })
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
