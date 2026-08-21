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
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnerGuard } from '../auth/guards/owner.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { CreateMemberDto } from './dto/create-member.dto';
import { UpdateMemberDto } from './dto/update-member.dto';
import { UsersService } from './users.service';

@Controller('users')
@UseGuards(JwtAuthGuard, OwnerGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  async list(@CurrentUser() authUser: AuthenticatedUser) {
    const users = await this.usersService.findByOrganization(
      new ObjectId(authUser.organizationId),
    );

    return users.map((user) => this.usersService.toResponse(user));
  }

  @Post()
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateMemberDto,
  ) {
    const user = await this.usersService.createMember(
      new ObjectId(authUser.organizationId),
      dto,
    );

    return this.usersService.toResponse(user);
  }

  @Patch(':id')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateMemberDto,
  ) {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Kullanıcı bulunamadı');
    }

    const user = await this.usersService.updateMember(
      new ObjectId(authUser.organizationId),
      new ObjectId(id),
      new ObjectId(authUser.userId),
      dto,
    );

    return this.usersService.toResponse(user);
  }
}
