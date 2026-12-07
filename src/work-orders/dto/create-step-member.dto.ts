import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { IsNewPassword } from '../../auth/dto/password.constants';

/**
 * Adim formundan ekip uyesi. Rol istemciden gelmez: :key'den türetilir
 * (imalat/montaj -> usta, teslimat -> sofor).
 */
export class CreateStepMemberDto {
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
}
