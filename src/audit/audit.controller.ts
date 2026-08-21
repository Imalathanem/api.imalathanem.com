import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnerGuard } from '../auth/guards/owner.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { AuditService } from './audit.service';
import { ListAuditDto } from './dto/list-audit.dto';

/** Denetim kaydi yalnizca sahibe acik: kim ne yapti sorusunun tek kaynagi. */
@Controller('audit')
@UseGuards(JwtAuthGuard, OwnerGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListAuditDto,
  ) {
    const { docs, total } = await this.auditService.list(
      new ObjectId(authUser.organizationId),
      {
        entity: query.entity,
        entityId: query.entityId ? new ObjectId(query.entityId) : undefined,
        action: query.action,
        actorUserId: query.actorUserId
          ? new ObjectId(query.actorUserId)
          : undefined,
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        page: query.page,
        pageSize: query.pageSize,
      },
    );

    return paginate(
      docs.map((doc) => this.auditService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }
}
