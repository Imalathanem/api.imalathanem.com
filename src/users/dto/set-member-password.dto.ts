import { IsNewPassword } from '../../auth/dto/password.constants';

export class SetMemberPasswordDto {
  @IsNewPassword()
  password!: string;
}
