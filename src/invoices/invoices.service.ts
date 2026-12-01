import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { ClientSession, Filter, ObjectId } from 'mongodb';
import {
  Currency,
  resolveCurrency,
} from '../common/customer/customer.constants';
import {
  EXEMPTION_CODES,
  findGibCode,
  SPECIAL_BASE_CODES,
  WITHHOLDING_CODES,
} from '../common/invoice/gib-codes';
import {
  ISSUED_STATUSES,
  PaymentStatus,
} from '../common/invoice/invoice.constants';
import {
  computeInvoice,
  validateInvoiceRules,
} from '../common/invoice/invoice-math';
import { resolvePagination } from '../common/pagination/pagination';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { CustomerDocument } from '../customers/types/customer.types';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from '../ledger/ledger.service';
import { INVOICES_COLLECTION } from './documents/invoice.document';
import {
  InvoiceDocument,
  InvoiceListFilters,
  InvoiceParty,
  InvoiceResponse,
  SaveInvoiceInput,
} from './types/invoice.types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function paymentStatusOf(
  doc: Pick<InvoiceDocument, 'paidAmount' | 'totals'>,
): PaymentStatus {
  if (doc.paidAmount <= 0) return 'odenmedi';
  if (doc.paidAmount >= doc.totals.payable) return 'odendi';
  return 'kismi';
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
