import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../common/transform/trim';
import {
  DISCOUNT_TYPES,
  DiscountType,
  QUOTE_VAT_RATES,
  QuoteVatRate,
} from '../../common/work-order/quote.utils';
import { OlcuLineDto } from './steps/olcu-line.dto';

export class CreateQuoteDto {
  /** Baslik opsiyonel: bos birakilirsa arayuzde "Teklif #n" gosterilir. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  title?: string;

  /**
   * Kalemli teklif: ara toplam kalemlerden hesaplanir, `amount` yok sayilir.
   * Kalem yoksa `amount` KDV haric ara toplamdir.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100, { message: 'En fazla 100 kalem girilebilir' })
  @ValidateNested({ each: true })
  @Type(() => OlcuLineDto)
  lines?: OlcuLineDto[];

  @ValidateIf((body: CreateQuoteDto) => !body.lines?.length)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Tutar sayı olmalıdır' })
  @Min(0.01, { message: 'Tutar 0’dan büyük olmalı' })
  amount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'İskonto sayı olmalıdır' })
  @Min(0, { message: 'İskonto negatif olamaz' })
  discount?: number;

  /** Genel iskonto: `discountType` tutar (TL) ya da yuzde; `discount`'u gecersiz kilar. */
  @IsOptional()
  @IsIn(DISCOUNT_TYPES, { message: 'Geçersiz iskonto türü' })
  discountType?: DiscountType;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'İskonto sayı olmalıdır' })
  @Min(0, { message: 'İskonto negatif olamaz' })
  discountValue?: number;

  /** Eski istemciler gondermez: KDV eklenmemis (0) sayilir. */
  @IsOptional()
  @Type(() => Number)
  @IsIn(QUOTE_VAT_RATES, { message: 'Geçersiz KDV oranı' })
  vatRate?: QuoteVatRate;

  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir geçerlilik tarihi girin' })
  validUntil?: string | null;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}
