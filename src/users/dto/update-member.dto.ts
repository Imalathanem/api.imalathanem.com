import { IsIn, IsMongoId, ValidateIf } from 'class-validator';
import {
  MEMBER_ROLES,
  MemberRole,
} from '../../common/process/process.constants';
import { UserStatus } from '../types/user.types';

export class UpdateMemberDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(MEMBER_ROLES, { message: 'Geçersiz rol' })
  role?: MemberRole;

  @ValidateIf((_, value) => value !== undefined)
  @IsMongoId({ message: 'Geçersiz rol' })
  roleId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['active', 'disabled'], { message: 'Geçersiz durum' })
  status?: UserStatus;
}
