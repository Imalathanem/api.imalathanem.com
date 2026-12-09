import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ObjectId } from 'mongodb';
import { OpsAccessGuard } from './ops-access.guard';
import { OrganizationsService } from './organizations.service';
import { OrganizationStatus } from './types/organization.types';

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
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: ListOrganizationsDto) {
    return this.organizations.listForOps(
      query.search?.trim() ?? '',
      query.before,
    );
  }

  @Patch(':id/status')
  @Header('Cache-Control', 'no-store')
  async updateStatus(@Param('id') id: string, @Body() dto: UpdateStatusDto) {
    if (!ObjectId.isValid(id)) {
      throw new BadRequestException('Firma kimliği geçersiz');
    }
    await this.organizations.updateStatus(new ObjectId(id), dto.status);
    return { status: dto.status };
  }
}
