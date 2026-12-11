import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { SessionsModule } from '../sessions/sessions.module';
import { SmsModule } from '../sms/sms.module';
import { MemberInvitationsService } from './member-invitations.service';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [OrganizationsModule, SessionsModule, MailModule, SmsModule],
  controllers: [UsersController, RolesController],
  providers: [UsersService, RolesService, MemberInvitationsService],
  exports: [UsersService, MemberInvitationsService],
})
export class UsersModule {}
