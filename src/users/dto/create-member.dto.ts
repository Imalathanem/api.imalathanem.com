import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { IsNewPassword } from '../../auth/dto/password.constants';
import {
  MEMBER_ROLES,
  MemberRole,
} from '../../common/process/process.constants';

export class CreateMemberDto {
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

  @IsIn(MEMBER_ROLES, { message: 'Geçersiz rol' })
  role!: MemberRole;
}
