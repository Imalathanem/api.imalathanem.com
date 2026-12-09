import {
  RequirePermissions,
  requireCustomPermissions,
} from '../common/access/permissions';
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
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UsersService } from '../users/users.service';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { CreateProductionDto } from './dto/create-production.dto';
import { ListProductionDto } from './dto/list-production.dto';
import { UpdateProductionStatusDto } from './dto/update-production-status.dto';
import { UpdateProductionDto } from './dto/update-production.dto';
import { ProductionService } from './production.service';

@Controller('production')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions('production.read')
export class ProductionController {
  constructor(
    private readonly productionService: ProductionService,
    private readonly usersService: UsersService,
    private readonly workOrdersService: WorkOrdersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListProductionDto,
  ) {
    const { docs, total } = await this.productionService.list(
      new ObjectId(authUser.organizationId),
      {
        search: query.search,
        status: query.status,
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
      docs.map((doc) => this.productionService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  @Get('stats')
  async stats(@CurrentUser() authUser: AuthenticatedUser) {
    return this.productionService.getStats(
      new ObjectId(authUser.organizationId),
    );
  }

  @Get(':id')
  async getById(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.productionService.findById(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );

    return this.productionService.toResponse(doc);
  }

  @Post()
  @RequirePermissions('production.write')
  @Roles('owner', 'usta')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateProductionDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const actorName = await this.resolveActorName(authUser.userId);

    // Is emri kodu, gecerlilik dogrulandiktan sonra kaynagindan alinir.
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

    const doc = await this.productionService.create({
      organizationId,
      productName: dto.productName,
      quantity: dto.quantity,
      unit: dto.unit,
      dueDate: new Date(dto.dueDate),
      assigneeName: dto.assigneeName ?? null,
      workOrderId,
      workOrderCode,
      note: dto.note ?? null,
      actorName,
    });

    return this.productionService.toResponse(doc);
  }

  @Patch(':id')
  @RequirePermissions('production.write')
  @Roles('owner', 'usta')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateProductionDto,
  ) {
    const doc = await this.productionService.update(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      {
        productName: dto.productName,
        quantity: dto.quantity,
        unit: dto.unit,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        assigneeName: dto.assigneeName,
        note: dto.note,
      },
    );

    return this.productionService.toResponse(doc);
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.productionService.softDelete(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  @Patch(':id/status')
  @RequirePermissions('production.write')
  @Roles('owner', 'usta')
  async updateStatus(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateProductionStatusDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.productionService.updateStatus(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      dto.status,
      actorName,
    );

    return this.productionService.toResponse(doc);
  }

  private async resolveActorName(userId: string): Promise<string> {
    const user = await this.usersService.findById(new ObjectId(userId));
    return user.name;
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Üretim emri bulunamadı');
    }

    return new ObjectId(id);
  }
}
