import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH } from './password.constants';

import { ForgotPasswordDto } from './forgot-password.dto';

export class LoginDto extends ForgotPasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'Şifre zorunludur' })
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `Şifre en fazla ${PASSWORD_MAX_LENGTH} karakter olabilir`,
  })
  password!: string;
}
