import { Transform } from 'class-transformer';
import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

/** Sevkiyat adimi: tek sofor, atama zorunlu degil. */
export class TeslimatStepDto {
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsOptional()
  @IsMongoId({ message: 'Geçersiz şoför' })
  driverId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
