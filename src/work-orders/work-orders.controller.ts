import {
  RequirePermissions,
  hasPermission,
  requireCustomPermissions,
  AccessSubject,
} from '../common/access/permissions';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { CustomersService } from '../customers/customers.service';
import { CustomerDocument } from '../customers/types/customer.types';
import { StockService } from '../stock/stock.service';
import { StockDocument } from '../stock/types/stock.types';
import { STOCK_UNIT_LABELS } from '../common/stock/stock.constants';
import {
  PROCESS_STEPS,
  ProcessStep,
  STEP_TO_ROLES,
} from '../common/process/process.constants';
import { WorkOrderStepData } from '../common/work-order/work-order-step.constants';
import {
  normalizeOlcuLines,
  normalizeQuoteLines,
  summarizeOlcuLines,
  sumOlcuLines,
} from '../common/work-order/olcu-line.utils';
import { computeQuoteTotals } from '../common/work-order/quote.utils';
import { WorkOrderUnit } from '../common/work-order/work-order.constants';
import { OrganizationsService } from '../organizations/organizations.service';
import { MemberRole } from '../common/process/process.constants';
import { UsersService } from '../users/users.service';
import { UserDocument } from '../users/types/user.types';
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { AddNoteDto } from './dto/add-note.dto';
import { CreateQuoteDto } from './dto/create-quote.dto';
import { CreateStepMemberDto } from './dto/create-step-member.dto';
import { DecideQuoteDto } from './dto/decide-quote.dto';
import { CreateWorkOrderDto } from './dto/create-work-order.dto';
import { ListWorkOrdersDto } from './dto/list-work-orders.dto';
import { UpdateWorkOrderStatusDto } from './dto/update-work-order-status.dto';
import { UpdateWorkOrderDto } from './dto/update-work-order.dto';
import { ImalatStepDto } from './dto/steps/imalat-step.dto';
import { MontajStepDto } from './dto/steps/montaj-step.dto';
import { OlcuStepDto } from './dto/steps/olcu-step.dto';
import { TeklifStepDto } from './dto/steps/teklif-step.dto';
import { TeslimatStepDto } from './dto/steps/teslimat-step.dto';
import { UpdateWorkOrderInput } from './types/work-order.types';
import { WorkOrdersService } from './work-orders.service';

/**
 * Adim govdesi anahtara gore degisir; class-validator'da ayrik birlesim yok.
 * Bu yuzden global ValidationPipe yerine :key uzerinden elle dogrulanir.
 */
const STEP_DTOS: Record<ProcessStep, ClassConstructor<object>> = {
  olcu: OlcuStepDto,
  teklif: TeklifStepDto,
  imalat: ImalatStepDto,
  teslimat: TeslimatStepDto,
  montaj: MontajStepDto,
};

@Controller('work-orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions('work.read')
export class WorkOrdersController {
  constructor(
    private readonly workOrdersService: WorkOrdersService,
    private readonly usersService: UsersService,
    private readonly customersService: CustomersService,
    private readonly stockService: StockService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListWorkOrdersDto,
  ) {
    const { docs, total } = await this.workOrdersService.list(
      new ObjectId(authUser.organizationId),
      {
        search: query.search,
        customerId: query.customerId
          ? new ObjectId(query.customerId)
          : undefined,
        status: query.status,
        sort: query.sort,
        page: query.page,
        pageSize: query.pageSize,
      },
    );

    return paginate(
      docs.map((doc) => this.toResponse(doc, authUser)),
      total,
      resolvePagination(query),
    );
  }

  @Get('stats')
  async stats(@CurrentUser() authUser: AuthenticatedUser) {
    return this.workOrdersService.getStats(
      new ObjectId(authUser.organizationId),
    );
  }

  /**
   * Adim atamasi icin ekip listesi. Rol :key'den turer (STEP_TO_ROLES);
   * GET /users owner'a kapali oldugu icin usta/sofor bu ucu kullanir.
   */
  @Get('step-members/:key')
  async stepMembers(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('key') key: string,
  ) {
    const stepKey = this.toStepKey(key);
    this.assertStepRole(authUser, stepKey);

    const users = await this.usersService.findByOrganization(
      new ObjectId(authUser.organizationId),
    );
    const activeUsers = users.filter((user) => user.status === 'active');
    const eligible = await Promise.all(
      activeUsers.map(async (user) =>
        hasPermission(
          user.role === 'custom'
            ? await this.usersService.accessSubject(user)
            : user,
          `step.${stepKey}`,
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

  /**
   * Adim formundan ekip uyesi. Rol :key'den turer. Hesap acmak yalnizca
   * sahibin yetkisi; digerleri mevcut ekipten secer (GET step-members).
   */
  @Post('step-members/:key')
  @Roles('owner')
  async createStepMember(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('key') key: string,
    @Body() dto: CreateStepMemberDto,
  ) {
    const stepKey = this.toStepKey(key);
    this.assertStepRole(authUser, stepKey);
    const role = this.stepMemberRole(stepKey);

    const user = await this.usersService.createMember(
      new ObjectId(authUser.organizationId),
      {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        password: dto.password,
        role,
      },
    );

    return {
      id: user._id.toHexString(),
      name: user.name,
      role: user.role,
    };
  }

  @Get(':id')
  async getById(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.workOrdersService.findById(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );

    return this.toResponse(doc, authUser);
  }

  @Post()
  @RequirePermissions('work.write')
  @Roles('owner', 'teklif')
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateWorkOrderDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    if (dto.customerId) requireCustomPermissions(authUser, 'finance.read');
    if (dto.productId) requireCustomPermissions(authUser, 'stock.read');
    const actorName = await this.resolveActorName(authUser.userId);
    const customer = await this.resolveCustomer(organizationId, dto.customerId);
    const customerName = customer?.name ?? dto.customerName?.trim();

    if (!customerName) {
      throw new BadRequestException('Müşteri seçin veya müşteri adı girin');
    }

    // Urun acilista zorunlu degil: is emri yalnizca musteri ile acilabilir,
    // urun/termin sonraki adimlarda girilir. Bos ad '' olarak saklanir.
    const product = await this.resolveProduct(organizationId, dto.productId);
    const productName = product?.name ?? dto.productName?.trim() ?? '';

    // Birim acilista bos birakilabilir; yalnizca gonderildiginde dogrulanir.
    if (product && dto.unit) {
      this.assertUnitAllowed(dto.unit, product);
    }

    // Adim seti ve sirasi acilista donar: Ayarlar'da sonradan yapilan
    // degisiklik devam eden isin sirasini ortasindan degistirmesin.
    const organization =
      await this.organizationsService.findById(organizationId);

    const doc = await this.workOrdersService.create({
      organizationId,
      // Baslik gonderilmemisse bos string saklanir: "henuz girilmedi" demek,
      // urun adiyla ayni sozlesme.
      title: dto.title?.trim() ?? '',
      customerId: customer?._id ?? null,
      customerName,
      productId: product?._id ?? null,
      productName,
      quantity: dto.quantity ?? null,
      unit: dto.unit ?? null,
      dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      assigneeName: dto.assigneeName ?? null,
      note: dto.note ?? null,
      processSteps: organization.processSteps ?? [],
      actorName,
    });

    return this.toResponse(doc, authUser);
  }

  @Patch(':id')
  @RequirePermissions('work.write')
  @Roles('owner', 'teklif')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateWorkOrderDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const workOrderId = this.toObjectId(id);
    if (dto.customerId) requireCustomPermissions(authUser, 'finance.read');
    if (dto.productId) requireCustomPermissions(authUser, 'stock.read');
    const customer = await this.resolveCustomer(organizationId, dto.customerId);

    // Birim ile urun birbirine bagli: ikisinden yalnizca biri gonderilse bile
    // gecerlilik, kayittaki guncel diger degerle birlikte kontrol edilmeli.
    const current = await this.workOrdersService.findById(
      organizationId,
      workOrderId,
    );
    const productId = dto.productId ?? current.productId?.toHexString();
    const product = await this.resolveProduct(organizationId, productId);

    // Birim henuz girilmemis olabilir; ancak bir deger varsa dogrulanir.
    // dto.unit === null "temizle" demek, gonderilmemis olmakla ayni degil.
    const effectiveUnit = dto.unit !== undefined ? dto.unit : current.unit;

    if (product && effectiveUnit) {
      this.assertUnitAllowed(effectiveUnit, product);
    }

    const doc = await this.workOrdersService.update(
      organizationId,
      workOrderId,
      {
        title: dto.title,
        customerId: customer?._id,
        customerName:
          customer?.name ??
          (authUser.role === 'custom' &&
          current.customerId &&
          !hasPermission(authUser, 'finance.read')
            ? undefined
            : dto.customerName),
        productId: dto.productId ? product?._id : undefined,
        productName: dto.productId
          ? (product?.name ?? dto.productName)
          : authUser.role === 'custom' &&
              current.productId &&
              !hasPermission(authUser, 'stock.read')
            ? undefined
            : dto.productName,
        quantity: dto.quantity,
        unit: dto.unit,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        assigneeName: dto.assigneeName,
        note: dto.note,
      },
    );

    return this.toResponse(doc, authUser);
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.workOrdersService.softDelete(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  /** Not ekleme her role acik: sahadaki herkes iş emrine bilgi düşebilmeli. */
  @Post(':id/notes')
  @RequirePermissions('work.note')
  async addNote(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AddNoteDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.workOrdersService.addNote(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      dto.message,
      actorName,
    );

    return this.toResponse(doc, authUser);
  }

  /** Teklif girisi ve karari teklif rolunun isi. Okuma her role acik. */
  @Post(':id/quotes')
  @RequirePermissions('quote.write')
  @Roles('owner', 'teklif')
  async addQuote(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateQuoteDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.workOrdersService.addQuote(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      { ...this.buildQuoteInput(dto), actorName },
    );

    return this.toResponse(doc, authUser);
  }

  @Put(':id/quotes/:quoteId')
  @RequirePermissions('quote.write')
  @Roles('owner', 'teklif')
  async updateQuote(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Param('quoteId') quoteId: string,
    @Body() dto: CreateQuoteDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.workOrdersService.updateQuote(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      quoteId,
      { ...this.buildQuoteInput(dto), actorName },
    );

    return this.toResponse(doc, authUser);
  }

  private buildQuoteInput(dto: CreateQuoteDto) {
    const lines = dto.lines?.length ? normalizeQuoteLines(dto.lines) : [];
    const totals = computeQuoteTotals({
      subtotal: lines.length ? sumOlcuLines(lines) : (dto.amount ?? 0),
      discount: dto.discount ?? 0,
      discountType: dto.discountType,
      discountValue: dto.discountValue,
      vatRate: dto.vatRate ?? 0,
    });

    return {
      title: dto.title ?? '',
      lines,
      ...totals,
      validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
      note: dto.note ?? null,
    };
  }

  @Delete(':id/quotes/:quoteId')
  @RequirePermissions('quote.write')
  @Roles('owner', 'teklif')
  async deleteQuote(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Param('quoteId') quoteId: string,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.workOrdersService.deleteQuote(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      quoteId,
      actorName,
    );

    return this.toResponse(doc, authUser);
  }

  @Patch(':id/quotes/:quoteId')
  @RequirePermissions('quote.write')
  @Roles('owner', 'teklif')
  async decideQuote(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Param('quoteId') quoteId: string,
    @Body() dto: DecideQuoteDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.workOrdersService.decideQuote(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      quoteId,
      dto.status,
      actorName,
    );

    return this.toResponse(doc, authUser);
  }

  @Patch(':id/status')
  @RequirePermissions('work.advance')
  @Roles('owner', 'usta', 'sofor')
  async updateStatus(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateWorkOrderStatusDto,
  ) {
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.workOrdersService.updateStatus(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      dto.status,
      actorName,
    );

    return this.toResponse(doc, authUser);
  }

  /**
   * Adim kaydi. Rol adima bagli oldugu icin @Roles kullanilamaz:
   * gereken rol :key parametresinden turer, owner her adimda yetkilidir.
   */
  @Put(':id/steps/:key')
  async saveStep(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Param('key') key: string,
    @Body() body: Record<string, unknown>,
  ) {
    const stepKey = this.toStepKey(key);
    this.assertStepRole(authUser, stepKey);

    const organizationId = new ObjectId(authUser.organizationId);
    const workOrderId = this.toObjectId(id);
    const dto = await this.validateStepBody(stepKey, body);
    const payload = await this.toStepPayload(organizationId, stepKey, dto);
    const actorName = await this.resolveActorName(authUser.userId);

    const doc = await this.workOrdersService.saveStep(
      organizationId,
      workOrderId,
      {
        key: stepKey,
        data: payload.data,
        fields: payload.fields,
        actorName,
      },
    );

    return this.toResponse(doc, authUser);
  }

  private toResponse(
    doc: Parameters<WorkOrdersService['toResponse']>[0],
    user: AuthenticatedUser,
  ) {
    const response = this.workOrdersService.toResponse(doc);
    if (user.role !== 'custom' || hasPermission(user, 'quote.read'))
      return response;
    return {
      ...response,
      quotes: [],
      approvedQuoteId: null,
      approvedAmount: null,
      activity: response.activity.filter((item) => item.type !== 'quote'),
    };
  }

  private toStepKey(key: string): ProcessStep {
    if (!PROCESS_STEPS.includes(key as ProcessStep)) {
      throw new NotFoundException('Adım bulunamadı');
    }

    return key as ProcessStep;
  }

  private assertStepRole(user: AccessSubject, key: ProcessStep): void {
    if (!hasPermission(user, `step.${key}`)) {
      throw new ForbiddenException('Bu adımı kaydetme yetkiniz yok');
    }
  }

  /**
   * Atama adimlarinda olusturulacak uyenin roli :key'den turer.
   * Olcu/teklif adiminda usta/sofor yok — formdan uye eklenmez.
   */
  private stepMemberRole(key: ProcessStep): MemberRole {
    const role = STEP_TO_ROLES[key][0];

    if (key === 'olcu' || key === 'teklif' || !role) {
      throw new BadRequestException('Bu adıma ekip üyesi eklenemez');
    }

    return role;
  }

  private async resolveStepMembers(
    organizationId: ObjectId,
    memberIds: string[],
    key: ProcessStep,
  ): Promise<Array<{ id: string; name: string }>> {
    const uniqueIds = [...new Set(memberIds)];
    if (uniqueIds.length === 0) {
      return [];
    }

    const users = await this.usersService.findByOrganization(organizationId);
    return Promise.all(
      uniqueIds.map((memberId) => this.pickStepMember(users, memberId, key)),
    );
  }

  /**
   * Adim atamasi ekipten secilir: istemci yalnizca id gonderir, ismi burada
   * cozup steps[].data icine denormalize ederiz (liste ekranlari join yapmasin).
   */
  private async resolveStepMember(
    organizationId: ObjectId,
    memberId: string,
    key: ProcessStep,
  ): Promise<{ id: string; name: string }> {
    const users = await this.usersService.findByOrganization(organizationId);
    return this.pickStepMember(users, memberId, key);
  }

  private async pickStepMember(
    users: UserDocument[],
    memberId: string,
    key: ProcessStep,
  ): Promise<{ id: string; name: string }> {
    const member = users.find((user) => user._id.toHexString() === memberId);

    if (!member || member.status !== 'active') {
      throw new BadRequestException('Seçilen kişi ekipte bulunamadı');
    }

    if (
      !hasPermission(
        member.role === 'custom'
          ? await this.usersService.accessSubject(member)
          : member,
        `step.${key}`,
      )
    ) {
      throw new BadRequestException(
        'Seçilen kişi bu adımın rolüne sahip değil',
      );
    }

    return { id: memberId, name: member.name };
  }

  private async validateStepBody(
    key: ProcessStep,
    body: Record<string, unknown>,
  ): Promise<object> {
    // TeklifStepDto bos: class-validator 0.14 forbidUnknownValues varsayilan
    // acik oldugu icin dogrulama metadatasi olmayan sinifi reddeder. Bu adimda
    // beklenen govde zaten bos — fazladan alan varsa reddet, gerisini gec.
    if (key === 'teklif') {
      if (Object.keys(body ?? {}).length > 0) {
        throw new BadRequestException('Teklif adımı gövde almaz');
      }

      return new TeklifStepDto();
    }

    const instance = plainToInstance(STEP_DTOS[key], body ?? {});
    const errors = await validate(instance, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    if (errors.length > 0) {
      throw new BadRequestException(
        errors.flatMap((error) => Object.values(error.constraints ?? {})),
      );
    }

    return instance;
  }

  /**
   * Adim govdesini steps[].data sekline cevirir. Uretim adimi ayrica is
   * emrinin ust duzey assigneeName alanini gunceller.
   */
  private async toStepPayload(
    organizationId: ObjectId,
    key: ProcessStep,
    dto: object,
  ): Promise<{
    data: WorkOrderStepData | null;
    fields?: UpdateWorkOrderInput;
  }> {
    if (key === 'olcu') {
      const input = dto as OlcuStepDto;

      if (input.lines?.length) {
        const lines = normalizeOlcuLines(input.lines);
        const totalAmount = sumOlcuLines(lines);

        return {
          data: {
            measuredAt: input.measuredAt ? new Date(input.measuredAt) : null,
            dimensions: summarizeOlcuLines(lines),
            lines,
            totalAmount,
            notes: input.notes?.trim() || null,
          },
        };
      }

      return {
        data: {
          measuredAt: input.measuredAt ? new Date(input.measuredAt) : null,
          dimensions: input.dimensions?.trim() ?? null,
          lines: [],
          totalAmount: 0,
          notes: input.notes?.trim() || null,
        },
      };
    }

    if (key === 'teslimat') {
      const input = dto as TeslimatStepDto;
      const member = input.driverId
        ? await this.resolveStepMember(organizationId, input.driverId, key)
        : null;

      return {
        data: {
          driverId: member?.id ?? null,
          driverName: member?.name ?? null,
          notes: input.notes?.trim() || null,
        },
      };
    }

    if (key === 'montaj') {
      const input = dto as MontajStepDto;
      const assignees = await this.resolveStepMembers(
        organizationId,
        input.assigneeIds ?? [],
        key,
      );
      const first = assignees[0];

      return {
        data: {
          assignees,
          assigneeId: first?.id ?? null,
          assigneeName: first?.name ?? null,
          notes: input.notes?.trim() || null,
        },
      };
    }

    if (key === 'imalat') {
      const input = dto as ImalatStepDto;
      const assignees = await this.resolveStepMembers(
        organizationId,
        input.assigneeIds ?? [],
        key,
      );
      const first = assignees[0];

      // Ust duzey assigneeName da guncellenir: liste ve raporlar sorumluyu
      // bu alandan okuyor.
      return {
        data: {
          assignees,
          assigneeId: first?.id ?? null,
          assigneeName: first?.name ?? null,
          notes: input.notes?.trim() || null,
        },
        fields: { assigneeName: first?.name ?? null },
      };
    }

    // Teklif adiminin govdesi bos; onay kontrolu serviste yapilir.
    return { data: {} };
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

  /** productId verilmisse stok kartini getirir; yoksa null. */
  private async resolveProduct(
    organizationId: ObjectId,
    productId: string | undefined,
  ): Promise<StockDocument | null> {
    if (!productId) {
      return null;
    }

    return this.stockService.findById(organizationId, new ObjectId(productId));
  }

  /**
   * Is emri birimi, stok kartinda tanimli birimlerden biri olmali.
   * Eski kartlarda units alani yok — tek birim varsayilir.
   */
  private assertUnitAllowed(
    unit: WorkOrderUnit,
    product: StockDocument | undefined,
  ): void {
    if (!product) {
      return;
    }

    const units = product.units?.length ? product.units : [product.unit];

    if (!units.includes(unit)) {
      const allowed = units.map((item) => STOCK_UNIT_LABELS[item]).join(', ');
      throw new BadRequestException(
        `${product.name} için geçerli birimler: ${allowed}`,
      );
    }
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('İş emri bulunamadı');
    }

    return new ObjectId(id);
  }

  private async resolveActorName(userId: string): Promise<string> {
    const user = await this.usersService.findById(new ObjectId(userId));
    return user.name;
  }
}
