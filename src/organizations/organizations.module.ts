import { Module } from '@nestjs/common';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';

import { OpsAccessGuard } from './ops-access.guard';
import { OpsOrganizationsController } from './ops-organizations.controller';

@Module({
  controllers: [OrganizationsController, OpsOrganizationsController],
  providers: [OrganizationsService, OpsAccessGuard],
  exports: [OrganizationsService],
})
export class OrganizationsModule {}
