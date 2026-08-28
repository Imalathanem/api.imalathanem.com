import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class OlcuStepDto {
  /** Olcunun alindigi tarih; sahada sonradan girilebilir. */
  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir ölçü tarihi girin' })
  measuredAt?: string | null;

  @IsString()
  @IsNotEmpty({ message: 'Ölçüleri girin' })
  @MaxLength(1000)
  dimensions!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
