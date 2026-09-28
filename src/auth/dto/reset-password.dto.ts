import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from './password.constants';

export class ResetPasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'Bağlantı geçersiz' })
  @MaxLength(200)
  token!: string;

  @IsNewPassword()
  newPassword!: string;
}
