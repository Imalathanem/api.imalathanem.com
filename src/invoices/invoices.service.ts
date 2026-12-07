import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { ClientSession, Filter, ObjectId } from 'mongodb';
import {
  Currency,
  formatMoney,
  resolveCurrency,
  TRANSACTION_TYPE_LABELS,
} from '../common/customer/customer.constants';
import {
  EXEMPTION_CODES,
  findGibCode,
  SPECIAL_BASE_CODES,
  WITHHOLDING_CODES,
} from '../common/invoice/gib-codes';
import {
  InvoiceDirection,
  InvoiceType,
  InvoiceUnit,
  ISSUED_STATUSES,
  PaymentStatus,
} from '../common/invoice/invoice.constants';
import {
  computeInvoice,
  validateInvoiceRules,
} from '../common/invoice/invoice-math';
import { resolvePagination } from '../common/pagination/pagination';
import { StockUnit } from '../common/stock/stock.constants';
import { olcuLineMeasure } from '../common/work-order/olcu-line.utils';
import { WorkOrderQuoteDocument } from '../work-orders/types/work-order.types';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { CustomerDocument } from '../customers/types/customer.types';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from '../ledger/ledger.service';
import { ORGANIZATIONS_COLLECTION } from '../organizations/documents/organization.document';
import {
  isBillingComplete,
  OrganizationDocument,
} from '../organizations/types/organization.types';
import {
  COUNTERS_COLLECTION,
  INVOICES_COLLECTION,
} from './documents/invoice.document';
import {
  InvoiceDocument,
  InvoiceLineInput,
  InvoiceListFilters,
  InvoiceParty,
  InvoiceResponse,
  SaveInvoiceInput,
  SyncQuoteDraftInput,
} from './types/invoice.types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function paymentStatusOf(
  doc: Pick<InvoiceDocument, 'paidAmount' | 'totals'>,
): PaymentStatus {
  if (doc.paidAmount <= 0) return 'odenmedi';
  if (doc.paidAmount >= doc.totals.payable) return 'odendi';
  return 'kismi';
}

/**
 * Faturanin defterdeki karsiligi. direction belgenin yonudur:
 * giden (satis) IADE = tedarikciye iade -> borcumuz azalir (+, iade_alis);
 * gelen (alis) IADE = musteri iadesi -> alacagimiz azalir (−, iade_satis).
 */
export function ledgerTypeFor(
  direction: InvoiceDirection,
  type: InvoiceType,
): 'fatura' | 'alis_faturasi' | 'iade_satis' | 'iade_alis' {
  if (type === 'IADE') {
    return direction === 'satis' ? 'iade_alis' : 'iade_satis';
  }
  return direction === 'satis' ? 'fatura' : 'alis_faturasi';
}

const STOCK_TO_INVOICE_UNIT: Record<StockUnit, InvoiceUnit> = {
  adet: 'C62',
  kg: 'KGM',
  metre: 'MTR',
  metrekare: 'MTK',
  takim: 'SET',
};

const toKurus = (tl: number): number => Math.round(tl * 100);

/**
 * Onayli teklifi fatura kalemlerine cevirir. Kalem ve genel iskontolar
 * faturanin genel iskontosunda toplanir; matrah teklifle ayni cikar. Kalemsiz
 * eski teklifler tek kalem olur.
 */
export function quoteToInvoiceLines(
  quote: WorkOrderQuoteDocument,
  workOrderCode: string,
): { lines: InvoiceLineInput[]; discountTotal: number } {
  const vatRate = quote.vatRate ?? 20;
  const common = {
    productId: null,
    discountRate: 0,
    vatRate,
    vatExemptionCode: null,
    withholdingCode: null,
    withholdingRate: null,
    specialBase: null,
    specialBaseCode: null,
  };

  const quoteLines = (quote.lines ?? []).filter(
    (line) => (line.unitPrice ?? 0) > 0 && olcuLineMeasure(line) > 0,
  );

  if (quoteLines.length === 0) {
    return {
      lines: [
        {
          ...common,
          description: quote.title
            ? `${workOrderCode} — ${quote.title}`
            : `${workOrderCode} teklifi`,
          quantity: 1,
          unit: 'C62',
          unitPrice: toKurus(quote.subtotal ?? quote.amount),
        },
      ],
      discountTotal: toKurus(quote.discount ?? 0),
    };
  }

  const lineDiscounts = quoteLines.reduce(
    (sum, line) => sum + (line.discountAmount ?? 0),
    0,
  );
  return {
    lines: quoteLines.map((line) => ({
      ...common,
      productId: line.productId ?? null,
      description: line.productName,
      // m2 = en x boy: float gurultusu temizlenir, mm hassasiyeti (6 hane) korunur.
      quantity: Math.round(olcuLineMeasure(line) * 1e6) / 1e6,
      unit: STOCK_TO_INVOICE_UNIT[line.unit] ?? 'C62',
      unitPrice: toKurus(line.unitPrice ?? 0),
    })),
    discountTotal: toKurus(lineDiscounts + (quote.discount ?? 0)),
  };
}

export function partyFrom(customer: CustomerDocument): InvoiceParty {
  return {
    name: customer.name,
    taxNumber: customer.taxNumber ?? '',
    taxOffice: customer.taxOffice ?? '',
    address: customer.address ?? '',
    district: customer.district ?? '',
    city: customer.city ?? '',
    email: customer.email ?? '',
  };
}

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly ledgerService: LedgerService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<InvoiceDocument>(INVOICES_COLLECTION);
  }

  private customers() {
    return this.databaseService
      .getCatalogDb()
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION);
  }

  private organizations() {
    return this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION);
  }

  async issue(
    organizationId: ObjectId,
    id: ObjectId,
    actorName: string,
  ): Promise<InvoiceDocument> {
    const draft = await this.findById(organizationId, id);
    if (draft.status !== 'taslak') {
      throw new BadRequestException('Yalnızca taslak fatura kesilebilir');
    }

    const organization = await this.organizations().findOne({
      _id: organizationId,
    });
    if (!isBillingComplete(organization?.billing)) {
      throw new BadRequestException(
        'Fatura kesmek için önce Ayarlar > Fatura bilgileri bölümünü doldurun',
      );
    }
    const series = organization.billing.invoiceSeries;

    const customer = await this.findCustomer(organizationId, draft.customerId);
    if (resolveCurrency(customer.currency) !== draft.currency) {
      throw new BadRequestException(
        `Bu cari ${resolveCurrency(customer.currency)} ile çalışıyor`,
      );
    }
    if (draft.type === 'IADE') {
      await this.assertRefInvoice(draft);
    }

    return this.databaseService.withTransaction(async (session) => {
      const now = new Date();
      const number = await this.nextNumber(
        organizationId,
        series,
        draft.issueDate.getFullYear(),
        session,
      );
      const ledgerType = ledgerTypeFor(draft.direction, draft.type);
      const amount = draft.totals.payable / 100;

      const entry = await this.ledgerService.post({
        organizationId,
        customerId: draft.customerId,
        type: ledgerType,
        amount,
        currency: draft.currency,
        actorName,
        source: 'invoice',
        invoiceId: draft._id,
        workOrderId: draft.workOrderId,
        message: `${TRANSACTION_TYPE_LABELS[ledgerType]}: ${formatMoney(amount, draft.currency)} — ${number}`,
        session,
      });

      const updated = await this.collection().findOneAndUpdate(
        { _id: id, organizationId, status: 'taslak', deletedAt: null },
        {
          $set: {
            status: 'kesildi',
            number,
            party: partyFrom(customer),
            ledgerEntryId: entry.id,
            issuedAt: now,
            updatedAt: now,
          },
        },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        throw new ConflictException(
          'Fatura bu sırada değişti, sayfayı yenileyin',
        );
      }
      return updated;
    });
  }

  async cancel(
    organizationId: ObjectId,
    id: ObjectId,
    actorName: string,
  ): Promise<InvoiceDocument> {
    const invoice = await this.findById(organizationId, id);
    if (invoice.status !== 'kesildi') {
      throw new BadRequestException(
        'Yalnızca kesilmiş fatura iptal edilebilir',
      );
    }
    if (invoice.paidAmount > 0) {
      throw new BadRequestException(
        'Bu faturaya bağlı tahsilat/ödeme var. Önce onları iptal edin.',
      );
    }

    return this.databaseService.withTransaction(async (session) => {
      const now = new Date();
      if (invoice.ledgerEntryId) {
        await this.ledgerService.reverse({
          organizationId,
          entryId: invoice.ledgerEntryId,
          actorName,
          source: 'invoice_reversal',
          message: `İptal: ${invoice.number} faturası`,
          session,
        });
      }

      const updated = await this.collection().findOneAndUpdate(
        { _id: id, organizationId, status: 'kesildi', paidAmount: 0 },
        { $set: { status: 'iptal', cancelledAt: now, updatedAt: now } },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        throw new ConflictException(
          'Fatura bu sırada değişti, sayfayı yenileyin',
        );
      }
      return updated;
    });
  }

  /** SERI + YIL + 9 hane; GIB 16 karakter bicimi. Transaction icinde atomik. */
  private async nextNumber(
    organizationId: ObjectId,
    series: string,
    year: number,
    session: ClientSession,
  ): Promise<string> {
    const counter = await this.databaseService
      .getCatalogDb()
      .collection<{ organizationId: ObjectId; key: string; seq: number }>(
        COUNTERS_COLLECTION,
      )
      .findOneAndUpdate(
        { organizationId, key: `${series}-${year}` },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after', session },
      );
    const seq = counter?.seq ?? 1;
    return `${series}${year}${String(seq).padStart(9, '0')}`;
  }

  private async assertRefInvoice(draft: InvoiceDocument): Promise<void> {
    const ref = draft.refInvoiceId
      ? await this.collection().findOne({
          _id: draft.refInvoiceId,
          organizationId: draft.organizationId,
          deletedAt: null,
        })
      : null;
    const valid =
      ref !== null &&
      ref.customerId.equals(draft.customerId) &&
      ref.direction !== draft.direction &&
      ref.type !== 'IADE' &&
      ISSUED_STATUSES.includes(ref.status);
    if (!valid) {
      throw new BadRequestException(
        'İade faturası, aynı carinin kesilmiş karşı yön faturasına bağlanmalı',
      );
    }
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
    session?: ClientSession,
  ): Promise<InvoiceDocument> {
    const doc = await this.collection().findOne(
      { _id: id, organizationId, deletedAt: null },
      { session },
    );
    if (!doc) {
      throw new NotFoundException('Fatura bulunamadı');
    }
    return doc;
  }

  async findCustomer(
    organizationId: ObjectId,
    customerId: ObjectId,
    session?: ClientSession,
  ): Promise<CustomerDocument> {
    const customer = await this.customers().findOne(
      { _id: customerId, organizationId, deletedAt: null },
      { session },
    );
    if (!customer) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }
    return customer;
  }

  async createDraft(input: SaveInvoiceInput): Promise<InvoiceDocument> {
    const customer = await this.findCustomer(
      input.organizationId,
      input.customerId,
    );
    const now = new Date();
    const doc: InvoiceDocument = {
      _id: new ObjectId(),
      ...this.buildBody(input, customer),
      organizationId: input.organizationId,
      documentKind: 'ic',
      status: 'taslak',
      number: null,
      uuid: null,
      paidAmount: 0,
      quoteId: null,
      ledgerEntryId: null,
      issuedAt: null,
      cancelledAt: null,
      createdBy: input.actorName,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.collection().insertOne(doc);
    return doc;
  }

  async updateDraft(
    organizationId: ObjectId,
    id: ObjectId,
    input: SaveInvoiceInput,
  ): Promise<InvoiceDocument> {
    const current = await this.findById(organizationId, id);
    if (current.status !== 'taslak') {
      throw new BadRequestException('Yalnızca taslak fatura düzenlenebilir');
    }
    const customer = await this.findCustomer(organizationId, input.customerId);

    const updated = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null, status: 'taslak' },
      { $set: { ...this.buildBody(input, customer), updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new BadRequestException('Yalnızca taslak fatura düzenlenebilir');
    }
    return updated;
  }

  async deleteDraft(organizationId: ObjectId, id: ObjectId): Promise<void> {
    const current = await this.findById(organizationId, id);
    if (current.status !== 'taslak') {
      throw new BadRequestException('Yalnızca taslak fatura silinebilir');
    }
    await this.collection().updateOne(
      { _id: id, organizationId, status: 'taslak' },
      { $set: { deletedAt: new Date(), updatedAt: new Date() } },
    );
  }

  async list(
    organizationId: ObjectId,
    filters: InvoiceListFilters,
  ): Promise<{ docs: InvoiceDocument[]; total: number }> {
    const query: Filter<InvoiceDocument> = { organizationId, deletedAt: null };
    if (filters.direction) query.direction = filters.direction;
    if (filters.status) query.status = filters.status;
    if (filters.customerId) query.customerId = filters.customerId;
    if (filters.workOrderId) query.workOrderId = filters.workOrderId;
    if (filters.from || filters.to) {
      query.issueDate = {
        ...(filters.from ? { $gte: filters.from } : {}),
        ...(filters.to ? { $lte: filters.to } : {}),
      };
    }
    if (filters.search) {
      const pattern = new RegExp(
        filters.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i',
      );
      query.$or = [{ number: pattern }, { 'party.name': pattern }];
    }

    // Odeme durumu: paidAmount onbellegi ile payable karsilastirilir.
    const payable = '$totals.payable';
    if (filters.paymentStatus === 'odenmedi') {
      query.paidAmount = 0;
    } else if (filters.paymentStatus === 'odendi') {
      query.$expr = { $gte: ['$paidAmount', payable] };
    } else if (filters.paymentStatus === 'kismi') {
      query.paidAmount = { $gt: 0 };
      query.$expr = { $lt: ['$paidAmount', payable] };
    } else if (filters.paymentStatus === 'gecikmis') {
      query.status = { $in: [...ISSUED_STATUSES] };
      query.dueDate = { $lt: startOfToday() };
      query.$expr = { $lt: ['$paidAmount', payable] };
    }

    const { skip, pageSize } = resolvePagination(filters);
    const [docs, total] = await Promise.all([
      this.collection()
        .find(query)
        .sort({ issueDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .toArray(),
      this.collection().countDocuments(query),
    ]);

    return { docs, total };
  }

  /**
   * Teklif onayi -> is emrine bagli taslak satis faturasi. Kesilmis fatura
   * varsa hicbir sey yapmaz; muhasebe karari kullanicinindir.
   */
  async syncQuoteDraft(
    input: SyncQuoteDraftInput,
  ): Promise<'created' | 'updated' | 'removed' | 'skipped'> {
    if (!input.customerId) return 'skipped';

    const existing = await this.collection().findOne({
      organizationId: input.organizationId,
      workOrderId: input.workOrderId,
      quoteId: { $ne: null },
      deletedAt: null,
      status: { $ne: 'iptal' },
    });

    if (existing && existing.status !== 'taslak') {
      this.logger.warn(
        `Teklif degisti ama ${input.workOrderCode} faturasi kesilmis; taslak guncellenmedi`,
      );
      return 'skipped';
    }

    const quote = input.approvedQuote;
    if (!quote || quote.amount <= 0) {
      if (!existing) return 'skipped';
      await this.collection().updateOne(
        { _id: existing._id, status: 'taslak' },
        { $set: { deletedAt: new Date(), updatedAt: new Date() } },
      );
      return 'removed';
    }

    const customer = await this.customers().findOne({
      _id: input.customerId,
      organizationId: input.organizationId,
      deletedAt: null,
    });
    // Doviz caride kur kullanicidan gelmeli; taslak uydurulmaz, elle kesilir.
    if (!customer || resolveCurrency(customer.currency) !== 'TRY') {
      return 'skipped';
    }

    const { lines, discountTotal } = quoteToInvoiceLines(
      quote,
      input.workOrderCode,
    );
    const draftInput: SaveInvoiceInput = {
      organizationId: input.organizationId,
      direction: 'satis',
      type: 'SATIS',
      customerId: input.customerId,
      issueDate: existing?.issueDate ?? new Date(),
      dueDate: null,
      currency: 'TRY',
      exchangeRate: null,
      lines,
      discountTotal,
      workOrderId: input.workOrderId,
      refInvoiceId: null,
      note: `${input.workOrderCode} — Teklif #${quote.no}`,
      actorName: input.actorName,
    };

    if (existing) {
      await this.collection().updateOne(
        { _id: existing._id, status: 'taslak' },
        {
          $set: {
            ...this.buildBody(draftInput, customer),
            quoteId: quote.id,
            updatedAt: new Date(),
          },
        },
      );
      return 'updated';
    }

    const created = await this.createDraft(draftInput);
    await this.collection().updateOne(
      { _id: created._id },
      { $set: { quoteId: quote.id } },
    );
    return 'created';
  }

  toResponse(doc: InvoiceDocument): InvoiceResponse {
    const remaining = Math.max(doc.totals.payable - doc.paidAmount, 0);
    const issued = ISSUED_STATUSES.includes(doc.status);

    return {
      id: doc._id.toHexString(),
      direction: doc.direction,
      type: doc.type,
      documentKind: doc.documentKind,
      status: doc.status,
      number: doc.number,
      customerId: doc.customerId.toHexString(),
      party: doc.party,
      issueDate: doc.issueDate.toISOString(),
      dueDate: doc.dueDate?.toISOString() ?? null,
      currency: doc.currency,
      exchangeRate: doc.exchangeRate,
      lines: doc.lines.map((line) => ({
        ...line,
        productId: line.productId?.toHexString() ?? null,
      })),
      discountTotal: doc.discountTotal,
      totals: doc.totals,
      paidAmount: doc.paidAmount,
      remaining,
      paymentStatus: paymentStatusOf(doc),
      overdue:
        issued &&
        remaining > 0 &&
        doc.dueDate !== null &&
        doc.dueDate < startOfToday(),
      workOrderId: doc.workOrderId?.toHexString() ?? null,
      quoteId: doc.quoteId,
      refInvoiceId: doc.refInvoiceId?.toHexString() ?? null,
      note: doc.note,
      issuedAt: doc.issuedAt?.toISOString() ?? null,
      cancelledAt: doc.cancelledAt?.toISOString() ?? null,
      createdBy: doc.createdBy,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  /** Taslak govdesi: dogrulama + sunucu hesaplari. */
  private buildBody(input: SaveInvoiceInput, customer: CustomerDocument) {
    this.assertCurrency(input.currency, input.exchangeRate, customer);

    for (const line of input.lines) {
      if (
        line.withholdingCode &&
        !findGibCode(WITHHOLDING_CODES, line.withholdingCode)
      ) {
        throw new BadRequestException(
          `Geçersiz tevkifat kodu: ${line.withholdingCode}`,
        );
      }
      if (
        line.vatExemptionCode &&
        !findGibCode(EXEMPTION_CODES, line.vatExemptionCode)
      ) {
        throw new BadRequestException(
          `Geçersiz istisna kodu: ${line.vatExemptionCode}`,
        );
      }
      if (
        line.specialBaseCode &&
        !findGibCode(SPECIAL_BASE_CODES, line.specialBaseCode)
      ) {
        throw new BadRequestException(
          `Geçersiz özel matrah kodu: ${line.specialBaseCode}`,
        );
      }
    }

    const ruleError = validateInvoiceRules(input);
    if (ruleError) {
      throw new BadRequestException(ruleError);
    }

    let computation;
    try {
      computation = computeInvoice(input.lines, input.discountTotal);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Fatura hesaplanamadı',
      );
    }

    return {
      direction: input.direction,
      type: input.type,
      customerId: input.customerId,
      party: partyFrom(customer),
      issueDate: input.issueDate,
      dueDate: input.dueDate ?? this.defaultDueDate(input.issueDate, customer),
      currency: input.currency,
      exchangeRate: input.currency === 'TRY' ? null : input.exchangeRate,
      lines: input.lines.map((line, index) => ({
        ...line,
        id: `kl-${randomBytes(4).toString('hex')}`,
        productId: line.productId ? new ObjectId(line.productId) : null,
        amounts: computation.lines[index],
      })),
      discountTotal: input.discountTotal,
      totals: computation.totals,
      workOrderId: input.workOrderId,
      refInvoiceId: input.refInvoiceId,
      note: input.note?.trim() || null,
    };
  }

  private assertCurrency(
    currency: Currency,
    exchangeRate: number | null,
    customer: CustomerDocument,
  ): void {
    const customerCurrency = resolveCurrency(customer.currency);
    if (currency !== customerCurrency) {
      throw new BadRequestException(
        `Bu cari ${customerCurrency} ile çalışıyor`,
      );
    }
    if (currency !== 'TRY' && !exchangeRate) {
      throw new BadRequestException('Döviz faturada kur girilmeli');
    }
  }

  private defaultDueDate(
    issueDate: Date,
    customer: CustomerDocument,
  ): Date | null {
    const days = customer.paymentTermDays;
    return days ? new Date(issueDate.getTime() + days * MS_PER_DAY) : null;
  }
}

function startOfToday(): Date {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}
