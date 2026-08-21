import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ConfirmUploadDto {
  /** upload-url yanitindaki anahtar; baska bir sey kabul edilmez. */
  @IsString()
  @IsNotEmpty({ message: 'Dosya anahtarı zorunludur' })
  @MaxLength(500)
  key!: string;
}
