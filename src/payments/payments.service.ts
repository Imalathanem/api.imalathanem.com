import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientSession, Filter, ObjectId } from 'mongodb';
import { CashAccountsService } from '../cash-accounts/cash-accounts.service';
import {
  formatMoney,
  resolveCurrency,
  TRANSACTION_TYPE_LABELS,
} from '../common/customer/customer.constants';
import { ISSUED_STATUSES } from '../common/invoice/invoice.constants';
import { resolvePagination } from '../common/pagination/pagination';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { CustomerDocument } from '../customers/types/customer.types';
import { DatabaseService } from '../database/database.service';
import { INVOICES_COLLECTION } from '../invoices/documents/invoice.document';
import { InvoiceDocument } from '../invoices/types/invoice.types';
import { LedgerService } from '../ledger/ledger.service';
import { autoAllocate } from './allocation';
import { PAYMENTS_COLLECTION } from './documents/payment.document';
import {
  AllocationInput,
  CreatePaymentInput,
  OpenInvoiceResponse,
  PaymentAllocationDocument,
  PaymentDirection,
  PaymentDocument,
  PaymentListFilters,
  PaymentResponse,
} from './types/payment.types';

/**
 * Tahsilat yalniz bize borc doguran faturalara (giden satis), odeme yalniz
 * bizim borclandigimiz faturalara (gelen alis) baglanir. IADE baglanmaz.
 */
function eligibleFilter(direction: PaymentDirection): Filter<InvoiceDocument> {
  return {
    direction: direction === 'tahsilat' ? 'satis' : 'alis',
    type: { $ne: 'IADE' },
    status: { $in: [...ISSUED_STATUSES] },
    deletedAt: null,
  };
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly ledgerService: LedgerService,
    private readonly cashAccountsService: CashAccountsService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<PaymentDocument>(PAYMENTS_COLLECTION);
  }

  private invoices() {
    return this.databaseService
      .getCatalogDb()
      .collection<InvoiceDocument>(INVOICES_COLLECTION);
  }

  private async findCustomer(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<CustomerDocument> {
    const customer = await this.databaseService
      .getCatalogDb()
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION)
      .findOne({ _id: id, organizationId, deletedAt: null });
    if (!customer) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }
    return customer;
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<PaymentDocument> {
    const doc = await this.collection().findOne({ _id: id, organizationId });
    if (!doc) {
      throw new NotFoundException('Tahsilat/ödeme bulunamadı');
    }
    return doc;
  }

  async openInvoices(
    organizationId: ObjectId,
    customerId: ObjectId,
    direction: PaymentDirection,
  ): Promise<OpenInvoiceResponse[]> {
    const docs = await this.invoices()
      .find({
        organizationId,
        customerId,
        ...eligibleFilter(direction),
        $expr: { $lt: ['$paidAmount', '$totals.payable'] },
      })
      .sort({ dueDate: 1, issueDate: 1 })
      .toArray();

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return docs.map((doc) => ({
      id: doc._id.toHexString(),
      number: doc.number,
      issueDate: doc.issueDate.toISOString(),
      dueDate: doc.dueDate?.toISOString() ?? null,
      payable: doc.totals.payable,
      remaining: doc.totals.payable - doc.paidAmount,
      overdue: doc.dueDate !== null && doc.dueDate < today,
    }));
  }

  async create(input: CreatePaymentInput): Promise<PaymentDocument> {
    const customer = await this.findCustomer(
      input.organizationId,
      input.customerId,
    );
    const account = await this.cashAccountsService.findActive(
      input.organizationId,
      input.accountId,
    );
    const currency = resolveCurrency(customer.currency);
    if (account.currency !== currency) {
      throw new BadRequestException(
        `Hesabın para birimi (${account.currency}) carinin para birimiyle (${currency}) aynı olmalı`,
      );
    }

    const allocations =
      input.allocations ??
      autoAllocate(
        input.amount,
        (
          await this.openInvoices(
            input.organizationId,
            input.customerId,
            input.direction,
          )
        ).map((open) => ({
          invoiceId: open.id,
          remaining: open.remaining,
          dueDate: open.dueDate ? new Date(open.dueDate) : null,
          issueDate: new Date(open.issueDate),
        })),
      ).map((a) => ({
        invoiceId: new ObjectId(a.invoiceId),
        amount: a.amount,
      }));

    this.assertTotal(
      allocations,
      input.amount,
      'Dağıtım toplamı ödeme tutarını aşamaz',
    );

    return this.databaseService.withTransaction(async (session) => {
      const paymentId = new ObjectId();
      const amountTl = input.amount / 100;
      const entry = await this.ledgerService.post({
        organizationId: input.organizationId,
        customerId: input.customerId,
        type: input.direction,
        amount: amountTl,
        currency,
        actorName: input.actorName,
        source: 'payment',
        paymentId,
        message: `${TRANSACTION_TYPE_LABELS[input.direction]}: ${formatMoney(amountTl, currency)} — ${account.name}${
          input.note ? ` — ${input.note}` : ''
        }`,
        session,
      });

      const movement = await this.cashAccountsService.postMovement({
        organizationId: input.organizationId,
        accountId: account._id,
        at: input.date,
        type: input.direction,
        amount: input.direction === 'tahsilat' ? input.amount : -input.amount,
        paymentId,
        note: `${customer.name}${input.note ? ` — ${input.note}` : ''}`,
        actorName: input.actorName,
        session,
      });

      await this.applyAllocations(
        input.organizationId,
        input.customerId,
        input.direction,
        allocations,
        session,
      );

      const doc: PaymentDocument = {
        _id: paymentId,
        organizationId: input.organizationId,
        direction: input.direction,
        customerId: input.customerId,
        customerName: customer.name,
        accountId: account._id,
        method: input.method,
        amount: input.amount,
        currency,
        date: input.date,
        allocations,
        note: input.note?.trim() || null,
        status: 'posted',
        ledgerEntryId: entry.id,
        cashMovementId: movement._id,
        actorName: input.actorName,
        reversedAt: null,
        createdAt: new Date(),
      };
      await this.collection().insertOne(doc, { session });
      return doc;
    });
  }

  async allocate(
    organizationId: ObjectId,
    paymentId: ObjectId,
    allocations: AllocationInput[],
  ): Promise<PaymentDocument> {
    const payment = await this.findById(organizationId, paymentId);
    if (payment.status !== 'posted') {
      throw new BadRequestException('İptal edilmiş işlem dağıtılamaz');
    }
    const unallocated = payment.amount - this.sum(payment.allocations);
    this.assertTotal(
      allocations,
      unallocated,
      'Dağıtım ödemenin boşta kalan tutarını aşıyor',
    );

    return this.databaseService.withTransaction(async (session) => {
      await this.applyAllocations(
        organizationId,
        payment.customerId,
        payment.direction,
        allocations,
        session,
      );
      const merged = this.merge(payment.allocations, allocations);
      const updated = await this.collection().findOneAndUpdate(
        {
          _id: paymentId,
          organizationId,
          status: 'posted',
          allocations: payment.allocations,
        },
        { $set: { allocations: merged } },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        throw new ConflictException(
          'İşlem bu sırada değişti, sayfayı yenileyin',
        );
      }
      return updated;
    });
  }

  async cancel(
    organizationId: ObjectId,
    paymentId: ObjectId,
    actorName: string,
  ): Promise<PaymentDocument> {
    const payment = await this.findById(organizationId, paymentId);
    if (payment.status !== 'posted') {
      throw new BadRequestException('Bu işlem zaten iptal edilmiş');
    }

    return this.databaseService.withTransaction(async (session) => {
      await this.ledgerService.reverse({
        organizationId,
        entryId: payment.ledgerEntryId,
        actorName,
        source: 'payment_reversal',
        message: `İptal: ${TRANSACTION_TYPE_LABELS[payment.direction]} ${formatMoney(payment.amount / 100, payment.currency)}`,
        session,
      });
      await this.cashAccountsService.reverseMovement(
        organizationId,
        payment.cashMovementId,
        actorName,
        session,
      );
      for (const allocation of payment.allocations) {
        await this.invoices().updateOne(
          { _id: allocation.invoiceId, organizationId },
          {
            $inc: { paidAmount: -allocation.amount },
            $set: { updatedAt: new Date() },
          },
          { session },
        );
      }
      const updated = await this.collection().findOneAndUpdate(
        { _id: paymentId, organizationId, status: 'posted' },
        {
          $set: { status: 'reversed', allocations: [], reversedAt: new Date() },
        },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        throw new ConflictException(
          'İşlem bu sırada değişti, sayfayı yenileyin',
        );
      }
      return updated;
    });
  }

  async list(
    organizationId: ObjectId,
    filters: PaymentListFilters,
  ): Promise<{ docs: PaymentDocument[]; total: number }> {
    const query: Filter<PaymentDocument> = { organizationId };
    if (filters.customerId) query.customerId = filters.customerId;
    if (filters.accountId) query.accountId = filters.accountId;
    if (filters.direction) query.direction = filters.direction;
    if (filters.from || filters.to) {
      query.date = {
        ...(filters.from ? { $gte: filters.from } : {}),
        ...(filters.to ? { $lte: filters.to } : {}),
      };
    }
    const { skip, pageSize } = resolvePagination(filters);
    const [docs, total] = await Promise.all([
      this.collection()
        .find(query)
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .toArray(),
      this.collection().countDocuments(query),
    ]);
    return { docs, total };
  }

  toResponse(doc: PaymentDocument): PaymentResponse {
    return {
      id: doc._id.toHexString(),
      direction: doc.direction,
      customerId: doc.customerId.toHexString(),
      customerName: doc.customerName,
      accountId: doc.accountId.toHexString(),
      method: doc.method,
      amount: doc.amount,
      unallocated:
        doc.status === 'posted' ? doc.amount - this.sum(doc.allocations) : 0,
      currency: doc.currency,
      date: doc.date.toISOString(),
      allocations: doc.allocations.map((a) => ({
        invoiceId: a.invoiceId.toHexString(),
        amount: a.amount,
      })),
      note: doc.note,
      status: doc.status,
      actorName: doc.actorName,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  /**
   * Her dagitim icin faturanin kalanini atomik kontrol edip paidAmount'u arttirir.
   * Eslesme yoksa (uygun degil ya da kalan asildi) transaction geri alinir.
   */
  private async applyAllocations(
    organizationId: ObjectId,
    customerId: ObjectId,
    direction: PaymentDirection,
    allocations: AllocationInput[],
    session: ClientSession,
  ): Promise<void> {
    for (const allocation of allocations) {
      const invoice = await this.invoices().findOne(
        {
          _id: allocation.invoiceId,
          organizationId,
          customerId,
          ...eligibleFilter(direction),
        },
        { session },
      );
      if (!invoice) {
        throw new BadRequestException('Bu fatura bu işleme bağlanamaz');
      }
      const result = await this.invoices().updateOne(
        {
          _id: allocation.invoiceId,
          organizationId,
          $expr: {
            $lte: [
              { $add: ['$paidAmount', allocation.amount] },
              '$totals.payable',
            ],
          },
        },
        {
          $inc: { paidAmount: allocation.amount },
          $set: { updatedAt: new Date() },
        },
        { session },
      );
      if (result.modifiedCount === 0) {
        throw new BadRequestException(
          'Dağıtım faturanın kalan tutarını aşıyor',
        );
      }
    }
  }

  private assertTotal(
    allocations: AllocationInput[],
    limit: number,
    message: string,
  ): void {
    const ids = allocations.map((a) => a.invoiceId.toHexString());
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Aynı fatura iki kez seçilmiş');
    }
    if (this.sum(allocations) > limit) {
      throw new BadRequestException(message);
    }
  }

  private sum(allocations: { amount: number }[]): number {
    return allocations.reduce((total, a) => total + a.amount, 0);
  }

  private merge(
    current: PaymentAllocationDocument[],
    added: AllocationInput[],
  ): PaymentAllocationDocument[] {
    const result = current.map((a) => ({ ...a }));
    for (const allocation of added) {
      const existing = result.find((a) =>
        a.invoiceId.equals(allocation.invoiceId),
      );
      if (existing) existing.amount += allocation.amount;
      else
        result.push({
          invoiceId: allocation.invoiceId,
          amount: allocation.amount,
        });
    }
    return result;
  }
}
