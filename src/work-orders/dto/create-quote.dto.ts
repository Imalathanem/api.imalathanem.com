import { Type } from 'class-transformer';
import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from '../../common/transform/trim';

export class CreateQuoteDto {
  /** Baslik opsiyonel: bos birakilirsa arayuzde "Teklif #n" gosterilir. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  title?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Tutar sayı olmalıdır' })
  @Min(0.01, { message: 'Tutar 0’dan büyük olmalı' })
  amount!: number;

  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir geçerlilik tarihi girin' })
  validUntil?: string | null;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}
