import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

/** Sevkiyat adimi: sofor atamasi ve sevkiyat notu. */
export class TeslimatStepDto {
  @IsMongoId({ message: 'Şoför seçin' })
  driverId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
