import { RequirePermissions } from '../common/access/permissions';
import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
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
import { AllocatePaymentDto } from './dto/allocate-payment.dto';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ListPaymentsDto } from './dto/list-payments.dto';
import { OpenInvoicesDto } from './dto/open-invoices.dto';
import { PaymentsService } from './payments.service';

@Controller('payments')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions('finance.read')
@Roles('owner', 'teklif')
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListPaymentsDto,
  ) {
    const { docs, total } = await this.paymentsService.list(
      new ObjectId(authUser.organizationId),
      {
        customerId: query.customerId
          ? new ObjectId(query.customerId)
          : undefined,
        accountId: query.accountId ? new ObjectId(query.accountId) : undefined,
        direction: query.direction,
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        page: query.page,
        pageSize: query.pageSize,
      },
    );
    return paginate(
      docs.map((doc) => this.paymentsService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  /** ':id' rotasindan once tanimli olmali. */
  @Get('open-invoices')
  async openInvoices(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: OpenInvoicesDto,
  ) {
    return this.paymentsService.openInvoices(
      new ObjectId(authUser.organizationId),
      new ObjectId(query.customerId),
      query.direction,
    );
  }

  @Post()
  @RequirePermissions('finance.write')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreatePaymentDto,
  ) {
    const doc = await this.paymentsService.create({
      organizationId: new ObjectId(authUser.organizationId),
      direction: dto.direction,
      customerId: new ObjectId(dto.customerId),
      accountId: new ObjectId(dto.accountId),
      method: dto.method,
      amount: dto.amount,
      date: new Date(dto.date),
      allocations:
        dto.allocations === undefined || dto.allocations === null
          ? null
          : dto.allocations.map((a) => ({
              invoiceId: new ObjectId(a.invoiceId),
              amount: a.amount,
            })),
      note: dto.note ?? null,
      actorName: await this.actorName(authUser),
    });
    return this.paymentsService.toResponse(doc);
  }

  @Post(':id/allocate')
  @RequirePermissions('finance.write')
  async allocate(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AllocatePaymentDto,
  ) {
    const doc = await this.paymentsService.allocate(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      dto.allocations.map((a) => ({
        invoiceId: new ObjectId(a.invoiceId),
        amount: a.amount,
      })),
    );
    return this.paymentsService.toResponse(doc);
  }

  @Post(':id/cancel')
  @RequirePermissions('finance.write')
  async cancel(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.paymentsService.cancel(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      await this.actorName(authUser),
    );
    return this.paymentsService.toResponse(doc);
  }

  private async actorName(authUser: AuthenticatedUser): Promise<string> {
    return (await this.usersService.findById(new ObjectId(authUser.userId)))
      .name;
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Tahsilat/ödeme bulunamadı');
    }
    return new ObjectId(id);
  }
}
