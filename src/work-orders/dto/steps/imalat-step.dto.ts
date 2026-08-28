import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Uretim adimi: isi yapacak usta ekipten secilir ve surec notu alinir.
 * Urun/miktar/birim/termin bu adimdan cikti — is emri duzenleme formunda.
 */
export class ImalatStepDto {
  @IsMongoId({ message: 'Usta seçin' })
  assigneeId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
