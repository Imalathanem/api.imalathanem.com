import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { SetMemberPasswordDto } from './dto/set-member-password.dto';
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

    return Promise.all(users.map((user) => this.toResponse(user)));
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

    return this.toResponse(user);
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

    return this.toResponse(user);
  }

  private async toResponse(
    user: Awaited<ReturnType<UsersService['findById']>>,
  ) {
    const access = await this.usersService.resolveAccess(user);
    return this.usersService.toResponse(user, access);
  }

  /** Sifresini unutan uyeye sahip yeni sifre verir. */
  @Patch(':id/password')
  @HttpCode(204)
  async setPassword(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SetMemberPasswordDto,
  ): Promise<void> {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Kullanıcı bulunamadı');
    }

    await this.usersService.resetMemberPassword(
      new ObjectId(authUser.organizationId),
      new ObjectId(id),
      new ObjectId(authUser.userId),
      dto.password,
    );
  }
}
