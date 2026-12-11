import { IsIn, IsString, MaxLength, ValidateIf } from 'class-validator';
import { InvitationChannel } from '../types/user.types';

export class InviteMemberDto {
  @IsIn(['email', 'sms'])
  channel!: InvitationChannel;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(254)
  destination?: string;
}
