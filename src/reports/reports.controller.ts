import { RequirePermissions } from '../common/access/permissions';
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { ReportRangeDto } from './dto/report-range.dto';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  /** Geciken is ve kritik stok; mali veri yok, tum rollere acik. */
  @Get('operations')
  @RequirePermissions('work.read', 'stock.read')
  async operations(@CurrentUser() authUser: AuthenticatedUser) {
    return this.reportsService.getOperations(
      new ObjectId(authUser.organizationId),
    );
  }

  /** Mali ozet: ciro ve alacak usta/sofor rolune acik degil. */
  @Get('summary')
  @RequirePermissions('reports.finance')
  @Roles('owner', 'teklif')
  async summary(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ReportRangeDto,
  ) {
    const { from, to } = this.reportsService.resolveRange(query.from, query.to);

    return this.reportsService.getSummary(
      new ObjectId(authUser.organizationId),
      from,
      to,
    );
  }
}
