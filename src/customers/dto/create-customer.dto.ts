import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../../common/transform/trim';
import {
  CURRENCIES,
  CUSTOMER_TYPES,
  Currency,
  CustomerType,
  TAX_NUMBER_PATTERN,
} from '../../common/customer/customer.constants';

/**
 * Zorunlu tek alan unvan/ad. Telefon, sehir, adres ve VKN/TC bos birakilabilir —
 * saha kaydini yavaslatmamak icin bilgi sonradan tamamlanabilir.
 */
export class CreateCustomerDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Ad soyad / unvan zorunludur' })
  @MinLength(2, { message: 'Ad soyad / unvan en az 2 karakter olmalı' })
  @MaxLength(200)
  name!: string;

  @IsIn(CUSTOMER_TYPES, { message: 'Geçersiz cari tipi' })
  type!: CustomerType;

  @IsOptional()
  @IsIn(CURRENCIES, { message: 'Geçersiz para birimi' })
  currency?: Currency;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  address?: string;

  // Bos deger de gecerli: alan zorunlu degil, girilirse 10 (VKN) ya da 11 (TC) hane.
  @IsOptional()
  @Trim()
  @IsString()
  @Matches(TAX_NUMBER_PATTERN, {
    message: 'VKN 10, TC kimlik numarası 11 haneli olmalı',
  })
  taxNumber?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  taxOffice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  district?: string;

  @IsOptional()
  @ValidateIf((dto: { email?: string }) => Boolean(dto.email))
  @IsEmail({}, { message: 'Geçerli bir e-posta girin' })
  email?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Vade gün sayısı tam sayı olmalı' })
  @Min(0)
  @Max(365)
  paymentTermDays?: number | null;
}
