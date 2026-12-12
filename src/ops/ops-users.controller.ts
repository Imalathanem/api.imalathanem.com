import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { Request } from 'express';
import { ObjectId } from 'mongodb';
import { OpsAccessGuard } from './ops-access.guard';
import { OpsAuditService } from './ops-audit.service';
import { OpsUsersService } from './ops-users.service';

class ListUsersDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(['active', 'disabled'])
  status?: 'active' | 'disabled';

  @IsOptional()
  @IsString()
  @MaxLength(32)
  role?: string;

  @IsOptional()
  @IsMongoId()
  organizationId?: string;

  @IsOptional()
  @IsMongoId()
  before?: string;
}

class UpdateUserStatusDto {
  @IsIn(['active', 'disabled'])
  status!: 'active' | 'disabled';
}

class DeleteUserDto {
  @IsString()
  @MaxLength(200)
  confirm!: string;
}

class ListAuditDto {
  @IsOptional()
  @IsMongoId()
  before?: string;
}

function parseId(id: string): ObjectId {
  if (!ObjectId.isValid(id)) {
    throw new BadRequestException('Kullanıcı kimliği geçersiz');
  }
  return new ObjectId(id);
}

@Controller('ops')
@UseGuards(OpsAccessGuard)
export class OpsUsersController {
  constructor(
    private readonly users: OpsUsersService,
    private readonly audit: OpsAuditService,
  ) {}

  @Get('users')
  list(@Query() query: ListUsersDto) {
    return this.users.list({ ...query, search: query.search?.trim() ?? '' });
  }

  @Patch('users/:id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
    @Req() request: Request,
  ) {
    await this.users.setStatus(parseId(id), dto.status, request.ip ?? '');
    return { status: dto.status };
  }

  @Get('users/:id/deletion-plan')
  deletionPlan(@Param('id') id: string) {
    return this.users.deletionPlan(parseId(id));
  }

  @Delete('users/:id')
  async remove(
    @Param('id') id: string,
    @Body() dto: DeleteUserDto,
    @Req() request: Request,
  ) {
    await this.users.remove(parseId(id), dto.confirm, request.ip ?? '');
    return { deleted: true };
  }

  @Get('audit')
  listAudit(@Query() query: ListAuditDto) {
    return this.audit.list(query.before);
  }
}
