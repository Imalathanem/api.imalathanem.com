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
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { UsersService } from '../users/users.service';
import { ListInvoicesDto } from './dto/list-invoices.dto';
import { SaveInvoiceDto } from './dto/save-invoice.dto';
import { InvoicesService } from './invoices.service';
import { SaveInvoiceInput } from './types/invoice.types';

@Controller('invoices')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions('finance.read')
@Roles('owner', 'teklif')
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListInvoicesDto,
  ) {
    const { docs, total } = await this.invoicesService.list(
      new ObjectId(authUser.organizationId),
      {
        direction: query.direction,
        status: query.status,
        customerId: query.customerId
          ? new ObjectId(query.customerId)
          : undefined,
        workOrderId: query.workOrderId
          ? new ObjectId(query.workOrderId)
          : undefined,
        paymentStatus: query.paymentStatus,
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      },
    );

    return paginate(
      docs.map((doc) => this.invoicesService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  @Get(':id')
  async getById(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.invoicesService.toResponse(
      await this.invoicesService.findById(
        new ObjectId(authUser.organizationId),
        this.toObjectId(id),
      ),
    );
  }

  @Post()
  @RequirePermissions('finance.write')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: SaveInvoiceDto,
  ) {
    const doc = await this.invoicesService.createDraft(
      await this.toInput(authUser, dto),
    );
    return this.invoicesService.toResponse(doc);
  }

  @Patch(':id')
  @RequirePermissions('finance.write')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SaveInvoiceDto,
  ) {
    const doc = await this.invoicesService.updateDraft(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      await this.toInput(authUser, dto),
    );
    return this.invoicesService.toResponse(doc);
  }

  @Delete(':id')
  @RequirePermissions('finance.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.invoicesService.deleteDraft(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  @Post(':id/issue')
  @RequirePermissions('finance.write')
  async issue(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.invoicesService.issue(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      await this.actorName(authUser),
    );
    return this.invoicesService.toResponse(doc);
  }

  @Post(':id/cancel')
  @RequirePermissions('finance.write')
  async cancel(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.invoicesService.cancel(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      await this.actorName(authUser),
    );
    return this.invoicesService.toResponse(doc);
  }

  private async actorName(authUser: AuthenticatedUser): Promise<string> {
    const actor = await this.usersService.findById(
      new ObjectId(authUser.userId),
    );
    return actor.name;
  }

  private async toInput(
    authUser: AuthenticatedUser,
    dto: SaveInvoiceDto,
  ): Promise<SaveInvoiceInput> {
    return {
      organizationId: new ObjectId(authUser.organizationId),
      direction: dto.direction,
      type: dto.type,
      customerId: new ObjectId(dto.customerId),
      issueDate: new Date(dto.issueDate),
      dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      currency: dto.currency,
      exchangeRate: dto.exchangeRate ?? null,
      lines: dto.lines.map((line) => ({
        productId: line.productId ?? null,
        description: line.description.trim(),
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        discountRate: line.discountRate,
        vatRate: line.vatRate,
        vatExemptionCode: line.vatExemptionCode || null,
        withholdingCode: line.withholdingCode || null,
        withholdingRate: line.withholdingRate ?? null,
        specialBase: line.specialBase ?? null,
        specialBaseCode: line.specialBaseCode || null,
      })),
      discountTotal: dto.discountTotal,
      workOrderId: dto.workOrderId ? new ObjectId(dto.workOrderId) : null,
      refInvoiceId: dto.refInvoiceId ? new ObjectId(dto.refInvoiceId) : null,
      note: dto.note ?? null,
      actorName: await this.actorName(authUser),
    };
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Fatura bulunamadı');
    }
    return new ObjectId(id);
  }
}
