import {
  RequirePermissions,
  hasPermission,
  requireCustomPermissions,
} from '../common/access/permissions';
import {
  BadRequestException,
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
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { CustomersService } from '../customers/customers.service';
import { UsersService } from '../users/users.service';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { CreateShipmentDto } from './dto/create-shipment.dto';
import { ListShipmentsDto } from './dto/list-shipments.dto';
import { UpdateShipmentStatusDto } from './dto/update-shipment-status.dto';
import { UpdateShipmentDto } from './dto/update-shipment.dto';
import { ShippingService } from './shipping.service';

@Controller('shipping')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions('shipping.read')
export class ShippingController {
  constructor(
    private readonly shippingService: ShippingService,
    private readonly usersService: UsersService,
    private readonly customersService: CustomersService,
    private readonly workOrdersService: WorkOrdersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListShipmentsDto,
  ) {
    const { docs, total } = await this.shippingService.list(
      new ObjectId(authUser.organizationId),
      {
        search: query.search,
        status: query.status,
        customerId: query.customerId
          ? new ObjectId(query.customerId)
          : undefined,
        workOrderId: query.workOrderId
          ? new ObjectId(query.workOrderId)
          : undefined,
        sort: query.sort,
        limit: query.limit,
        page: query.page,
        pageSize: query.pageSize,
      },
    );

    return paginate(
      docs.map((doc) => this.shippingService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  @Get('stats')
  async stats(@CurrentUser() authUser: AuthenticatedUser) {
    return this.shippingService.getStats(new ObjectId(authUser.organizationId));
  }

  /**
   * Sofor secimi icin ekip listesi. GET /users owner'a kapali oldugundan
   * sevkiyat yetkisi olan sofor de bu ucu kullanabilsin diye burada duruyor.
   */
  @Get('drivers')
  @RequirePermissions('shipping.write')
  @Roles('owner', 'sofor')
  async drivers(@CurrentUser() authUser: AuthenticatedUser) {
    const users = await this.usersService.findByOrganization(
      new ObjectId(authUser.organizationId),
    );

    const activeUsers = users.filter(
      (user) =>
        user.status === 'active' ||
        (authUser.role !== 'custom' && user.role !== 'custom'),
    );
    const eligible = await Promise.all(
      activeUsers.map(async (user) =>
        hasPermission(
          user.role === 'custom'
            ? await this.usersService.accessSubject(user)
            : user,
          'shipping.write',
        ),
      ),
    );
    return activeUsers
      .filter((_, index) => eligible[index])
      .map((user) => ({
        id: user._id.toHexString(),
        name: user.name,
        role: user.role,
      }));
  }

  @Get(':id')
  async getById(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.shippingService.findById(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );

    return this.shippingService.toResponse(doc);
  }

  @Post()
  @RequirePermissions('shipping.write')
  @Roles('owner', 'sofor')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateShipmentDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const actorName = await this.resolveActorName(authUser.userId);

    let customerId: ObjectId | null = null;
    let customerName = dto.customerName?.trim();

    if (dto.customerId) {
      requireCustomPermissions(authUser, 'finance.read');
      const customer = await this.customersService.findById(
        organizationId,
        new ObjectId(dto.customerId),
      );

      if (customer.type !== 'musteri') {
        throw new BadRequestException(
          'Seçilen cari müşteri değil, sevkiyat açılamaz',
        );
      }

      customerId = customer._id;
      customerName = customer.name;
    }

    if (!customerName) {
      throw new BadRequestException('Müşteri seçin veya müşteri adı girin');
    }

    let workOrderId: ObjectId | null = null;
    let workOrderCode: string | null = null;

    if (dto.workOrderId) {
      requireCustomPermissions(authUser, 'work.read');
      const workOrder = await this.workOrdersService.findById(
        organizationId,
        new ObjectId(dto.workOrderId),
      );
      workOrderId = workOrder._id;
      workOrderCode = workOrder.code;
    }

    const driver = await this.resolveDriver(
      organizationId,
      dto.driverUserId,
      authUser.role === 'custom',
    );

    const doc = await this.shippingService.create({
      organizationId,
      customerId,
      customerName,
      address: dto.address,
      packageCount: dto.packageCount,
      dueDate: new Date(dto.dueDate),
      vehiclePlate: dto.vehiclePlate ?? null,
      driverUserId: driver?.id ?? null,
      driverName: driver?.name ?? null,
      workOrderId,
      workOrderCode,
      note: dto.note ?? null,
      actorName,
    });

    return this.shippingService.toResponse(doc);
  }

  @Patch(':id')
  @RequirePermissions('shipping.write')
  @Roles('owner', 'sofor')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateShipmentDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const driver =
      dto.driverUserId === undefined
        ? undefined
        : await this.resolveDriver(
            organizationId,
            dto.driverUserId,
            authUser.role === 'custom',
          );

    const doc = await this.shippingService.update(
      organizationId,
      this.toObjectId(id),
      {
        address: dto.address,
        packageCount: dto.packageCount,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        vehiclePlate: dto.vehiclePlate,
        driverUserId: driver === undefined ? undefined : (driver?.id ?? null),
        driverName: driver === undefined ? undefined : (driver?.name ?? null),
        note: dto.note,
      },
    );

    return this.shippingService.toResponse(doc);
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.shippingService.softDelete(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  @Patch(':id/status')
  @RequirePermissions('shipping.write')
  @Roles('owner', 'sofor')
  async updateStatus(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateShipmentStatusDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.shippingService.updateStatus(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      dto.status,
      actorName,
    );

    return this.shippingService.toResponse(doc);
  }

  /** Soforun ayni organizasyonda oldugunu dogrular; adi kaynagindan alir. */
  private async resolveDriver(
    organizationId: ObjectId,
    driverUserId: string | null | undefined,
    checkEligibility: boolean,
  ): Promise<{ id: ObjectId; name: string } | null> {
    if (!driverUserId) {
      return null;
    }

    const user = await this.usersService.findById(new ObjectId(driverUserId));

    if (
      !user.organizationId.equals(organizationId) ||
      ((checkEligibility || user.role === 'custom') &&
        (user.status !== 'active' ||
          !hasPermission(
            user.role === 'custom'
              ? await this.usersService.accessSubject(user)
              : user,
            'shipping.write',
          )))
    ) {
      throw new NotFoundException('Şoför bulunamadı');
    }

    return { id: user._id, name: user.name };
  }

  private async resolveActorName(userId: string): Promise<string> {
    const user = await this.usersService.findById(new ObjectId(userId));
    return user.name;
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Sevkiyat bulunamadı');
    }

    return new ObjectId(id);
  }
}
