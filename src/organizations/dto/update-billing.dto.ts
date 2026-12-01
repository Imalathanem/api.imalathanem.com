import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { INVOICE_SERIES_PATTERN } from '../../common/invoice/invoice.constants';

export class UpdateBillingDto {
  @IsString()
  @MinLength(2, { message: 'Unvan en az 2 karakter olmalı' })
  @MaxLength(200)
  legalName!: string;

  @Matches(/^(\d{10}|\d{11})$/, {
    message: 'Vergi no 10 (VKN) veya 11 (TCKN) haneli olmalı',
  })
  taxNumber!: string;

  @IsString()
  @MinLength(2, { message: 'Vergi dairesi girin' })
  @MaxLength(100)
  taxOffice!: string;

  @IsString()
  @MinLength(5, { message: 'Adres girin' })
  @MaxLength(500)
  address!: string;

  @IsString()
  @MaxLength(100)
  district!: string;

  @IsString()
  @MinLength(2, { message: 'İl girin' })
  @MaxLength(100)
  city!: string;

  @IsString()
  @MaxLength(30)
  phone!: string;

  @ValidateIf((dto: UpdateBillingDto) => dto.email !== '')
  @IsEmail({}, { message: 'Geçerli bir e-posta girin' })
  email!: string;

  @IsOptional()
  @Matches(/^TR\d{24}$/, { message: 'IBAN TR ile başlayan 26 karakter olmalı' })
  iban?: string | null;

  @Matches(INVOICE_SERIES_PATTERN, {
    message: 'Seri 3 büyük harf olmalı (ör. IMA)',
  })
  invoiceSeries!: string;
}
