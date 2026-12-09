import { RequirePermissions } from '../common/access/permissions';
import {
  Body,
  Controller,
  Delete,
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
import { DEFAULT_CURRENCY } from '../common/customer/customer.constants';
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UsersService } from '../users/users.service';
import { CustomersService } from './customers.service';
import { AddTransactionDto } from './dto/add-transaction.dto';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { ListCustomersDto } from './dto/list-customers.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

@Controller('customers')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions('finance.read')
// Cari bakiye ve hareket icerir: saha ekibine (usta, sofor) kapali.
// Metot uzerindeki @Roles bunu daraltir (silme yalnizca owner).
@Roles('owner', 'teklif')
export class CustomersController {
  constructor(
    private readonly customersService: CustomersService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListCustomersDto,
  ) {
    const { docs, total } = await this.customersService.list(
      new ObjectId(authUser.organizationId),
      {
        search: query.search,
        tone: query.tone,
        type: query.type,
        sort: query.sort,
        limit: query.limit,
        page: query.page,
        pageSize: query.pageSize,
      },
    );

    return paginate(
      docs.map((doc) => this.customersService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  @Get('stats')
  async stats(@CurrentUser() authUser: AuthenticatedUser) {
    return this.customersService.getStats(
      new ObjectId(authUser.organizationId),
    );
  }

  @Get(':id')
  async getById(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.customersService.findById(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );

    return this.customersService.toResponseWithLedger(
      new ObjectId(authUser.organizationId),
      doc,
    );
  }

  @Post()
  @RequirePermissions('finance.write')
  @Roles('owner', 'teklif')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateCustomerDto,
  ) {
    const doc = await this.customersService.create({
      organizationId: new ObjectId(authUser.organizationId),
      name: dto.name,
      type: dto.type,
      currency: dto.currency ?? DEFAULT_CURRENCY,
      phone: dto.phone ?? '',
      city: dto.city ?? '',
      address: dto.address ?? '',
      taxOffice: dto.taxOffice ?? '',
      district: dto.district ?? '',
      email: dto.email ?? '',
      paymentTermDays: dto.paymentTermDays ?? null,
      taxNumber: dto.taxNumber ?? '',
      note: dto.note ?? null,
    });

    return this.customersService.toResponse(doc);
  }

  @Patch(':id')
  @RequirePermissions('finance.write')
  @Roles('owner', 'teklif')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const doc = await this.customersService.update(
      organizationId,
      this.toObjectId(id),
      {
        name: dto.name,
        type: dto.type,
        currency: dto.currency,
        phone: dto.phone,
        city: dto.city,
        address: dto.address,
        taxOffice: dto.taxOffice,
        district: dto.district,
        email: dto.email,
        paymentTermDays: dto.paymentTermDays,
        taxNumber: dto.taxNumber,
        note: dto.note,
      },
    );

    return this.customersService.toResponseWithLedger(organizationId, doc);
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.customersService.softDelete(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  @Post(':id/transactions')
  @RequirePermissions('finance.write')
  @Roles('owner', 'teklif')
  async addTransaction(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AddTransactionDto,
  ) {
    const actor = await this.usersService.findById(
      new ObjectId(authUser.userId),
    );

    const organizationId = new ObjectId(authUser.organizationId);
    const doc = await this.customersService.addTransaction(
      organizationId,
      this.toObjectId(id),
      {
        type: dto.type,
        amount: dto.amount,
        note: dto.note ?? null,
        actorName: actor.name,
      },
    );

    return this.customersService.toResponseWithLedger(organizationId, doc);
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }

    return new ObjectId(id);
  }
}
