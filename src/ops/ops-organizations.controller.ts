import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ObjectId } from 'mongodb';
import { OrganizationsService } from '../organizations/organizations.service';
import { OrganizationStatus } from '../organizations/types/organization.types';
import { OpsAccessGuard } from './ops-access.guard';
import { OpsAuditService } from './ops-audit.service';

class ListOrganizationsDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsMongoId()
  before?: string;
}

class UpdateStatusDto {
  @IsIn(['active', 'disabled'])
  status!: OrganizationStatus;
}

@Controller('ops/organizations')
@UseGuards(OpsAccessGuard)
export class OpsOrganizationsController {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly audit: OpsAuditService,
  ) {}

  @Get()
  list(@Query() query: ListOrganizationsDto) {
    return this.organizations.listForOps(
      query.search?.trim() ?? '',
      query.before,
    );
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
    @Req() request: Request,
  ) {
    if (!ObjectId.isValid(id)) {
      throw new BadRequestException('Firma kimliği geçersiz');
    }
    await this.organizations.updateStatus(new ObjectId(id), dto.status);
    await this.audit.record({
      action: 'organization_status',
      targetType: 'organization',
      targetId: id,
      summary: `Firma ${dto.status === 'disabled' ? 'askıya alındı' : 'yeniden etkinleştirildi'}`,
      ip: request.ip ?? '',
    });
    return { status: dto.status };
  }
}
