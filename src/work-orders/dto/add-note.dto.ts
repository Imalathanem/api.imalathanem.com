import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class AddNoteDto {
  @IsString()
  @IsNotEmpty({ message: 'Not boş olamaz' })
  @MaxLength(1000)
  message!: string;
}
