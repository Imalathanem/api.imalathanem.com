import { RequirePermissions } from '../common/access/permissions';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { UsersService } from '../users/users.service';
import { CashAccountsService } from './cash-accounts.service';
import { CreateCashAccountDto } from './dto/create-cash-account.dto';
import { ListMovementsDto } from './dto/list-movements.dto';
import { TransferDto } from './dto/transfer.dto';
import { UpdateCashAccountDto } from './dto/update-cash-account.dto';

@Controller('cash-accounts')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions('finance.read')
@Roles('owner', 'teklif')
export class CashAccountsController {
  constructor(
    private readonly cashAccountsService: CashAccountsService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query('archived') archived?: string,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    await this.cashAccountsService.ensureDefault(organizationId);
    const docs = await this.cashAccountsService.list(
      organizationId,
      archived === 'true',
    );
    return docs.map((doc) => this.cashAccountsService.toResponse(doc));
  }

  @Post()
  @RequirePermissions('finance.write')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateCashAccountDto,
  ) {
    const doc = await this.cashAccountsService.create({
      organizationId: new ObjectId(authUser.organizationId),
      kind: dto.kind,
      name: dto.name,
      currency: dto.currency,
      iban: dto.iban || null,
      openingBalance: dto.openingBalance ?? 0,
      actorName: await this.actorName(authUser),
    });
    return this.cashAccountsService.toResponse(doc);
  }

  @Post('transfers')
  @RequirePermissions('finance.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async transfer(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: TransferDto,
  ): Promise<void> {
    await this.cashAccountsService.transfer({
      organizationId: new ObjectId(authUser.organizationId),
      fromAccountId: new ObjectId(dto.fromAccountId),
      toAccountId: new ObjectId(dto.toAccountId),
      amount: dto.amount,
      at: new Date(dto.date),
      note: dto.note?.trim() || null,
      actorName: await this.actorName(authUser),
    });
  }

  @Patch(':id')
  @RequirePermissions('finance.write')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateCashAccountDto,
  ) {
    const doc = await this.cashAccountsService.update(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      { name: dto.name, iban: dto.iban },
    );
    return this.cashAccountsService.toResponse(doc);
  }

  @Post(':id/archive')
  @RequirePermissions('finance.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async archive(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.cashAccountsService.archive(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  @Get(':id/movements')
  async movements(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Query() query: ListMovementsDto,
  ) {
    const { docs, total } = await this.cashAccountsService.movements(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      {
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        page: query.page,
        pageSize: query.pageSize,
      },
    );
    return paginate(
      docs.map((doc) => this.cashAccountsService.movementToResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  private async actorName(authUser: AuthenticatedUser): Promise<string> {
    return (await this.usersService.findById(new ObjectId(authUser.userId)))
      .name;
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Kasa/banka hesabı bulunamadı');
    }
    return new ObjectId(id);
  }
}
