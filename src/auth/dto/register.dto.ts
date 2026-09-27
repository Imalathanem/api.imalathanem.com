import {
  Equals,
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { IsNewPassword } from './password.constants';

export class RegisterDto {
  @IsString()
  @IsNotEmpty({ message: 'İmalathane adı zorunludur' })
  @MaxLength(120)
  organizationName!: string;

  @IsString()
  @IsNotEmpty({ message: 'Ad soyad zorunludur' })
  @MaxLength(120)
  name!: string;

  @IsEmail({}, { message: 'Geçerli bir e-posta adresi girin' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @IsNotEmpty({ message: 'Telefon zorunludur' })
  @Matches(/^(\+90|0)?[1-9]\d{9}$/, {
    message: 'Geçerli bir telefon numarası girin',
  })
  phone!: string;

  @IsNewPassword()
  password!: string;

  /** Kullanim kosullari ve KVKK aydinlatma metni onayi; kayit icin zorunlu. */
  @Equals(true, {
    message: 'Kullanım koşullarını ve KVKK aydınlatma metnini onaylamalısınız',
  })
  acceptTerms!: boolean;
}
