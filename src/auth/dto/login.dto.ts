import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH } from './password.constants';

export class LoginDto {
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi girin' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @IsNotEmpty({ message: 'Şifre zorunludur' })
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `Şifre en fazla ${PASSWORD_MAX_LENGTH} karakter olabilir`,
  })
  password!: string;
}
