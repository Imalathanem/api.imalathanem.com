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
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UsersService } from '../users/users.service';
import { AddStockMovementDto } from './dto/add-movement.dto';
import { CreateStockDto } from './dto/create-stock.dto';
import { ListStockDto } from './dto/list-stock.dto';
import { UpdateStockDto } from './dto/update-stock.dto';
import { StockService } from './stock.service';

@Controller('stock')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions('stock.read')
export class StockController {
  constructor(
    private readonly stockService: StockService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListStockDto,
  ) {
    const { docs, total } = await this.stockService.list(
      new ObjectId(authUser.organizationId),
      {
        search: query.search,
        tone: query.tone,
        sort: query.sort,
        limit: query.limit,
        page: query.page,
        pageSize: query.pageSize,
      },
    );

    return paginate(
      docs.map((doc) => this.stockService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  @Get('stats')
  async stats(@CurrentUser() authUser: AuthenticatedUser) {
    return this.stockService.getStats(new ObjectId(authUser.organizationId));
  }

  @Get(':id')
  async getById(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.stockService.findById(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );

    return this.stockService.toResponse(doc);
  }

  @Post()
  @RequirePermissions('stock.write')
  @Roles('owner', 'usta')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateStockDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.stockService.create({
      organizationId: new ObjectId(authUser.organizationId),
      name: dto.name,
      sku: dto.sku,
      quantity: dto.quantity,
      unit: dto.unit,
      units: dto.units,
      minLevel: dto.minLevel,
      location: dto.location ?? '',
      note: dto.note ?? null,
      unitPrices: dto.unitPrices,
      actorName,
    });

    return this.stockService.toResponse(doc);
  }

  @Patch(':id')
  @RequirePermissions('stock.write')
  @Roles('owner', 'usta')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateStockDto,
  ) {
    const doc = await this.stockService.update(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      {
        name: dto.name,
        sku: dto.sku,
        unit: dto.unit,
        units: dto.units,
        minLevel: dto.minLevel,
        location: dto.location,
        note: dto.note,
        unitPrices: dto.unitPrices,
      },
    );

    return this.stockService.toResponse(doc);
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.stockService.softDelete(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  @Post(':id/movements')
  @RequirePermissions('stock.write')
  @Roles('owner', 'usta')
  async addMovement(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AddStockMovementDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.stockService.addMovement(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      {
        type: dto.type,
        quantity: dto.quantity,
        note: dto.note ?? null,
        actorName,
      },
    );

    return this.stockService.toResponse(doc);
  }

  private async resolveActorName(userId: string): Promise<string> {
    const user = await this.usersService.findById(new ObjectId(userId));
    return user.name;
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Stok kartı bulunamadı');
    }

    return new ObjectId(id);
  }
}
