import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsString,
  MaxLength,
} from 'class-validator';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnerGuard } from '../auth/guards/owner.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { Permission, PERMISSIONS } from '../common/access/permissions';
import { RolesService } from './roles.service';

class SaveRoleDto {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(PERMISSIONS, { each: true })
  permissions!: Permission[];
}

@Controller('roles')
@UseGuards(JwtAuthGuard, OwnerGuard)
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  catalog(@CurrentUser() user: AuthenticatedUser) {
    return this.roles.catalog(new ObjectId(user.organizationId));
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: SaveRoleDto) {
    return this.roles.save(
      new ObjectId(user.organizationId),
      dto.name,
      dto.permissions,
    );
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SaveRoleDto,
  ) {
    if (!ObjectId.isValid(id)) throw new NotFoundException('Rol bulunamadı');
    return this.roles.save(
      new ObjectId(user.organizationId),
      dto.name,
      dto.permissions,
      new ObjectId(id),
    );
  }
}
