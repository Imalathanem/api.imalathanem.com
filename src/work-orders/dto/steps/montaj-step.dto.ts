import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

/** Montaj adimi: usta atamasi ve montaj notu. */
export class MontajStepDto {
  @IsMongoId({ message: 'Usta seçin' })
  assigneeId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
