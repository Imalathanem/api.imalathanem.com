import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { ObjectId } from 'mongodb';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UsersService } from '../users/users.service';
import { AuditService } from './audit.service';
import {
  AuditAction,
  AuditEntity,
  RecordAuditInput,
} from './types/audit.types';

/** Controller sinif adi -> denetim varligi. Listede olmayan controller kaydedilmez. */
const CONTROLLER_ENTITY: Record<string, AuditEntity> = {
  CustomersController: 'customer',
  WorkOrdersController: 'work_order',
  StockController: 'stock',
  ProductionController: 'production',
  ShippingController: 'shipment',
  UsersController: 'user',
  OrganizationsController: 'organization',
  FilesController: 'file',
  InvoicesController: 'invoice',
  PaymentsController: 'payment',
  CashAccountsController: 'cash_account',
};

const ENTITY_LABELS: Record<AuditEntity, string> = {
  customer: 'Cari',
  work_order: 'İş emri',
  stock: 'Stok kartı',
  production: 'Üretim emri',
  shipment: 'Sevkiyat',
  user: 'Ekip üyesi',
  organization: 'Organizasyon',
  file: 'Dosya',
  invoice: 'Fatura',
  payment: 'Tahsilat/ödeme',
  cash_account: 'Kasa/banka hesabı',
};

const ACTION_LABELS: Record<AuditAction, string> = {
  create: 'oluşturuldu',
  update: 'güncellendi',
  delete: 'silindi',
  status: 'durumu değişti',
  movement: 'hareketi eklendi',
  transaction: 'hareketi eklendi',
  note: 'notu eklendi',
  upload: 'yüklendi',
  quote: 'teklifi işlendi',
};

interface MutationRequest {
  method: string;
  url: string;
  params: Record<string, string>;
  body: unknown;
  user?: AuthenticatedUser;
}

/**
 * Yazma isteklerini tek yerden denetim kaydina cevirir.
 * Her controller'a tek tek cagri serpistirmek yerine burada durur:
 * yeni bir uc eklendiginde kaydi unutmak mumkun degil.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly auditService: AuditService,
    private readonly usersService: UsersService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<MutationRequest>();
    const entity = CONTROLLER_ENTITY[context.getClass().name];
    const action = this.resolveAction(request.method, request.url);

    // Okuma istekleri, kimlik uclari ve tanimsiz controller'lar kayit disi.
    if (!entity || !action || !request.user) {
      return next.handle();
    }

    const authUser = request.user;

    return next.handle().pipe(
      tap((response: unknown) => {
        void this.write(authUser, entity, action, request, response);
      }),
    );
  }

  private resolveAction(method: string, url: string): AuditAction | null {
    const path = url.split('?')[0] ?? '';

    if (method === 'DELETE') {
      return 'delete';
    }

    if (method === 'POST') {
      if (path.endsWith('/transactions')) return 'transaction';
      if (path.endsWith('/movements')) return 'movement';
      if (path.endsWith('/notes')) return 'note';
      if (path.endsWith('/quotes')) return 'quote';
      if (path.endsWith('/files')) return 'upload';
      if (path.endsWith('/issue') || path.endsWith('/cancel')) return 'status';
      if (path.endsWith('/allocate') || path.endsWith('/archive'))
        return 'update';
      if (path.endsWith('/transfers')) return 'movement';
      return 'create';
    }

    if (method === 'PATCH' || method === 'PUT') {
      if (path.endsWith('/status')) return 'status';
      // .../quotes/:quoteId — teklif karari genel guncelleme sayilmasin.
      if (path.includes('/quotes/')) return 'quote';
      return 'update';
    }

    return null;
  }

  private async write(
    authUser: AuthenticatedUser,
    entity: AuditEntity,
    action: AuditAction,
    request: MutationRequest,
    response: unknown,
  ): Promise<void> {
    const body = response as Record<string, unknown> | undefined;
    const responseId = typeof body?.id === 'string' ? body.id : undefined;
    const rawId = responseId ?? request.params?.id;
    const code =
      typeof body?.code === 'string'
        ? body.code
        : typeof body?.number === 'string'
          ? body.number
          : null;

    const input: RecordAuditInput = {
      organizationId: new ObjectId(authUser.organizationId),
      actorUserId: new ObjectId(authUser.userId),
      actorName: await this.resolveActorName(authUser.userId),
      actorRole: authUser.role,
      action,
      entity,
      entityId: rawId && ObjectId.isValid(rawId) ? new ObjectId(rawId) : null,
      entityCode: code,
      summary: this.buildSummary(entity, action, code, request.body),
      payload: AuditService.sanitizePayload(request.body),
    };

    await this.auditService.record(input);
  }

  private buildSummary(
    entity: AuditEntity,
    action: AuditAction,
    code: string | null,
    body: unknown,
  ): string {
    const subject = code
      ? `${ENTITY_LABELS[entity]} ${code}`
      : ENTITY_LABELS[entity];

    if (action === 'status') {
      const status =
        body && typeof body === 'object' && 'status' in body
          ? String((body as { status: unknown }).status)
          : null;
      return status
        ? `${subject} durumu: ${status}`
        : `${subject} durumu değişti`;
    }

    return `${subject} ${ACTION_LABELS[action]}`;
  }

  private async resolveActorName(userId: string): Promise<string> {
    try {
      const user = await this.usersService.findById(new ObjectId(userId));
      return user.name;
    } catch {
      return 'Bilinmeyen kullanıcı';
    }
  }
}
