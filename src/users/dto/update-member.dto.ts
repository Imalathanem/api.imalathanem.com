import { IsIn, IsOptional } from 'class-validator';
import {
  MEMBER_ROLES,
  MemberRole,
} from '../../common/process/process.constants';
import { UserStatus } from '../types/user.types';

export class UpdateMemberDto {
  @IsOptional()
  @IsIn(MEMBER_ROLES, { message: 'Geçersiz rol' })
  role?: MemberRole;

  @IsOptional()
  @IsIn(['active', 'disabled'], { message: 'Geçersiz durum' })
  status?: UserStatus;
}
