import {
  BadRequestException,
  Body,
  Controller,
  Get,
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
import { CustomersService } from '../customers/customers.service';
import { CustomerDocument } from '../customers/types/customer.types';
import { UsersService } from '../users/users.service';
import { CreateWorkOrderDto } from './dto/create-work-order.dto';
import { ListWorkOrdersDto } from './dto/list-work-orders.dto';
import { UpdateWorkOrderStatusDto } from './dto/update-work-order-status.dto';
import { WorkOrdersService } from './work-orders.service';

@Controller('work-orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class WorkOrdersController {
  constructor(
    private readonly workOrdersService: WorkOrdersService,
    private readonly usersService: UsersService,
    private readonly customersService: CustomersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListWorkOrdersDto,
  ) {
    const docs = await this.workOrdersService.list(
      new ObjectId(authUser.organizationId),
      {
        search: query.search,
        customerId: query.customerId
          ? new ObjectId(query.customerId)
          : undefined,
        status: query.status,
        sort: query.sort,
        limit: query.limit,
      },
    );

    return docs.map((doc) => this.workOrdersService.toResponse(doc));
  }

  @Get('stats')
  async stats(@CurrentUser() authUser: AuthenticatedUser) {
    return this.workOrdersService.getStats(
      new ObjectId(authUser.organizationId),
    );
  }

  @Get(':id')
  async getById(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('İş emri bulunamadı');
    }

    const doc = await this.workOrdersService.findById(
      new ObjectId(authUser.organizationId),
      new ObjectId(id),
    );

    return this.workOrdersService.toResponse(doc);
  }

  @Post()
  @Roles('owner', 'teklif')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateWorkOrderDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const actorName = await this.resolveActorName(authUser.userId);
    const customer = await this.resolveCustomer(organizationId, dto.customerId);
    const customerName = customer?.name ?? dto.customerName?.trim();

    if (!customerName) {
      throw new BadRequestException('Müşteri seçin veya müşteri adı girin');
    }

    const doc = await this.workOrdersService.create({
      organizationId,
      customerId: customer?._id ?? null,
      customerName,
      productName: dto.productName,
      quantity: dto.quantity,
      unit: dto.unit,
      dueDate: new Date(dto.dueDate),
      assigneeName: dto.assigneeName ?? null,
      note: dto.note ?? null,
      actorName,
    });

    return this.workOrdersService.toResponse(doc);
  }

  @Patch(':id/status')
  @Roles('owner', 'usta', 'sofor')
  async updateStatus(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateWorkOrderStatusDto,
  ) {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('İş emri bulunamadı');
    }

    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.workOrdersService.updateStatus(
      new ObjectId(authUser.organizationId),
      new ObjectId(id),
      dto.status,
      actorName,
    );

    return this.workOrdersService.toResponse(doc);
  }

  /** customerId verilmişse cariyi doğrular; müşteri tipinde olmayanı reddeder. */
  private async resolveCustomer(
    organizationId: ObjectId,
    customerId: string | undefined,
  ): Promise<CustomerDocument | null> {
    if (!customerId) {
      return null;
    }

    const customer = await this.customersService.findById(
      organizationId,
      new ObjectId(customerId),
    );

    if (customer.type !== 'musteri') {
      throw new BadRequestException(
        'Seçilen cari müşteri değil, iş emri açılamaz',
      );
    }

    return customer;
  }

  private async resolveActorName(userId: string): Promise<string> {
    const user = await this.usersService.findById(new ObjectId(userId));
    return user.name;
  }
}
