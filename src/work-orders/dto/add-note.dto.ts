import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class AddNoteDto {
  // IsNotEmpty kirpma yapmaz: bosluktan ibaret not gecmesin diye once trim.
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Not boş olamaz' })
  @MaxLength(1000)
  message!: string;
}
