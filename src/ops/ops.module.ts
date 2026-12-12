import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { OrganizationsModule } from '../organizations/organizations.module';
import { UsersModule } from '../users/users.module';
import { OpsAccessGuard } from './ops-access.guard';
import { OpsAuditService } from './ops-audit.service';
import { OpsInsightsController } from './ops-insights.controller';
import { OpsInsightsService } from './ops-insights.service';
import { OpsOrganizationsController } from './ops-organizations.controller';
import { OpsSessionController } from './ops-session.controller';
import { OpsSessionService } from './ops-session.service';
import { OpsUsersController } from './ops-users.controller';
import { OpsUsersService } from './ops-users.service';

/** Platform yönetimi (ops.imalathanem.com): firmalar arası, firma kullanıcısı olmayan erişim. */
@Module({
  imports: [JwtModule.register({}), OrganizationsModule, UsersModule],
  controllers: [
    OpsSessionController,
    OpsOrganizationsController,
    OpsUsersController,
    OpsInsightsController,
  ],
  providers: [
    OpsAccessGuard,
    OpsSessionService,
    OpsAuditService,
    OpsUsersService,
    OpsInsightsService,
  ],
})
export class OpsModule {}
