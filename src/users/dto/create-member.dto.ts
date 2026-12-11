import {
  IsEmail,
  IsIn,
  IsMongoId,
  ValidateIf,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  MEMBER_ROLES,
  MemberRole,
} from '../../common/process/process.constants';

export class MemberDetailsDto {
  @IsString()
  @IsNotEmpty({ message: 'Ad soyad zorunludur' })
  @MaxLength(120)
  name!: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi girin' })
  @MaxLength(254)
  email?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^(\+90|0)?[1-9]\d{9}$/, {
    message: 'Geçerli bir telefon numarası girin',
  })
  phone?: string;
}

export class CreateMemberDto extends MemberDetailsDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(MEMBER_ROLES, { message: 'Geçersiz rol' })
  role?: MemberRole;

  @ValidateIf((_, value) => value !== undefined)
  @IsMongoId({ message: 'Geçersiz rol' })
  roleId?: string;
}
