import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { MongoServerError, ObjectId } from 'mongodb';
import {
  applyTransactionDelta,
  formatMoney,
  resolveCurrency,
  reverseTypeFor,
  TRANSACTION_TYPE_LABELS,
} from '../common/customer/customer.constants';
import { DatabaseService } from '../database/database.service';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { CustomerDocument } from '../customers/types/customer.types';
import { LEDGER_ENTRIES_COLLECTION } from './documents/ledger-entry.document';
import {
  LedgerEntryDocument,
  LedgerEntryResponse,
  PostLedgerEntryInput,
  ReverseLedgerEntryInput,
  SyncQuoteFaturaInput,
  SyncQuoteFaturaResult,
} from './types/ledger.types';

const DUPLICATE_KEY_ERROR = 11000;

@Injectable()
export class LedgerService implements OnModuleInit {
  private readonly logger = new Logger(LedgerService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    await this.migrateEmbeddedTransactions();
  }

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<LedgerEntryDocument>(LEDGER_ENTRIES_COLLECTION);
  }

  private customers() {
    return this.databaseService
      .getCatalogDb()
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION);
  }

  async listByCustomer(
    organizationId: ObjectId,
    customerId: ObjectId,
  ): Promise<LedgerEntryDocument[]> {
    return this.collection()
      .find({ organizationId, customerId })
      .sort({ at: -1 })
      .toArray();
  }

  async post(input: PostLedgerEntryInput): Promise<LedgerEntryDocument> {
    const session = input.session;
    const customer = await this.customers().findOne(
      {
        _id: input.customerId,
        organizationId: input.organizationId,
        deletedAt: null,
      },
      { session },
    );

    if (!customer) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }

    const now = new Date();
    const at = input.at ?? now;
    const amount = input.amount;
    const currency = input.currency ?? resolveCurrency(customer.currency);
    const note = input.note?.trim();
    const message =
      input.message ??
      `${TRANSACTION_TYPE_LABELS[input.type]}: ${formatMoney(amount, currency)}${
        note ? ` — ${note}` : ''
      }`;

    const entry: LedgerEntryDocument = {
      _id: new ObjectId(),
      id: input.id ?? this.newEntryId(),
      organizationId: input.organizationId,
      customerId: input.customerId,
      at,
      actorName: input.actorName,
      type: input.type,
      amount,
      currency,
      message,
      source: input.source,
      status: 'posted',
      workOrderId: input.workOrderId ?? null,
      quoteId: input.quoteId ?? null,
      reversesEntryId: input.reversesEntryId ?? null,
      invoiceId: input.invoiceId ?? null,
      paymentId: input.paymentId ?? null,
      createdAt: now,
    };

    try {
      await this.collection().insertOne(entry, { session });
    } catch (error) {
      const isDuplicate =
        error instanceof MongoServerError && error.code === DUPLICATE_KEY_ERROR;
      if (isDuplicate && input.id) {
        const existing = await this.collection().findOne(
          { organizationId: input.organizationId, id: input.id },
          { session },
        );
        if (existing) {
          return existing;
        }
      }
      throw error;
    }

    if (!input.skipBalance) {
      const delta = applyTransactionDelta(0, input.type, amount);
      const updated = await this.customers().findOneAndUpdate(
        {
          _id: input.customerId,
          organizationId: input.organizationId,
          deletedAt: null,
        },
        { $inc: { balance: delta }, $set: { updatedAt: now } },
        { returnDocument: 'after', session },
      );

      if (!updated) {
        // Transaction icindeyse geri alma transaction'in isi.
        if (!session) {
          await this.collection().deleteOne({ _id: entry._id });
        }
        throw new NotFoundException('Cari hesap bulunamadı');
      }
    }

    return entry;
  }

  /**
   * Bir hareketi ters kayitla geri alir. Ters kayit ayni tutarda, ters
   * yonde yeni bir harekettir; orijinal silinmez, 'reversed' isaretlenir.
   */
  async reverse(input: ReverseLedgerEntryInput): Promise<LedgerEntryDocument> {
    const original = await this.collection().findOne(
      { organizationId: input.organizationId, id: input.entryId },
      { session: input.session },
    );

    if (!original) {
      throw new NotFoundException('Cari hareketi bulunamadı');
    }
    if (original.status !== 'posted') {
      throw new ConflictException('Hareket zaten iptal edilmiş');
    }

    const marked = await this.collection().updateOne(
      { _id: original._id, status: 'posted' },
      { $set: { status: 'reversed' } },
      { session: input.session },
    );
    if (marked.modifiedCount === 0) {
      throw new ConflictException('Hareket zaten iptal edilmiş');
    }

    return this.post({
      organizationId: original.organizationId,
      customerId: original.customerId,
      type: reverseTypeFor(original.type),
      amount: original.amount,
      currency: resolveCurrency(original.currency),
      actorName: input.actorName,
      source: input.source,
      message: input.message,
      invoiceId: original.invoiceId ?? null,
      paymentId: original.paymentId ?? null,
      workOrderId: original.workOrderId,
      reversesEntryId: original.id,
      session: input.session,
    });
  }

  /**
   * @deprecated Teklif onayi artik InvoicesService.syncQuoteDraft ile taslak fatura uretir.
   * Onayli teklif ile carideki otomatik faturayi senkron tutar.
   * Acik quote_approval varsa ve hedef farkliysa iptal eder; hedef varsa yeni fatura acar.
   */
  async syncQuoteFatura(
    input: SyncQuoteFaturaInput,
  ): Promise<SyncQuoteFaturaResult> {
    if (!input.customerId) {
      return { ok: false, reason: 'no_customer' };
    }

    const customer = await this.customers().findOne({
      _id: input.customerId,
      organizationId: input.organizationId,
      deletedAt: null,
    });

    if (!customer) {
      return { ok: false, reason: 'customer_not_found' };
    }

    const open = await this.collection().findOne({
      organizationId: input.organizationId,
      workOrderId: input.workOrderId,
      source: 'quote_approval',
      status: 'posted',
    });

    const targetQuoteId = input.approvedQuoteId;
    const targetAmount = input.approvedAmount;

    if (open) {
      const same =
        targetQuoteId !== null &&
        targetAmount !== null &&
        open.quoteId === targetQuoteId &&
        open.amount === targetAmount;

      if (same) {
        return { ok: true, reason: 'unchanged' };
      }

      await this.reverseQuoteFatura(open, input.actorName, input.workOrderCode);
    }

    if (targetQuoteId !== null && targetAmount !== null && targetAmount > 0) {
      await this.post({
        organizationId: input.organizationId,
        customerId: input.customerId,
        type: 'fatura',
        amount: targetAmount,
        actorName: input.actorName,
        source: 'quote_approval',
        workOrderId: input.workOrderId,
        quoteId: targetQuoteId,
        message: `${TRANSACTION_TYPE_LABELS.fatura}: ${formatMoney(targetAmount, resolveCurrency(customer.currency))} — ${input.workOrderCode} teklif onayı`,
      });
      return { ok: true, reason: 'synced' };
    }

    return { ok: true, reason: open ? 'reversed' : 'noop' };
  }

  toResponse(doc: LedgerEntryDocument): LedgerEntryResponse {
    return {
      id: doc.id,
      at: doc.at.toISOString(),
      actorName: doc.actorName,
      type: doc.type,
      amount: doc.amount,
      currency: resolveCurrency(doc.currency),
      message: doc.message,
      source: doc.source,
      status: doc.status,
      workOrderId: doc.workOrderId?.toHexString() ?? null,
      quoteId: doc.quoteId,
      reversesEntryId: doc.reversesEntryId,
      invoiceId: doc.invoiceId?.toHexString() ?? null,
      paymentId: doc.paymentId?.toHexString() ?? null,
    };
  }

  toTransactionShape(doc: LedgerEntryDocument): {
    id: string;
    at: string;
    actorName: string;
    type: LedgerEntryDocument['type'];
    amount: number;
    message: string;
  } {
    return {
      id: doc.id,
      at: doc.at.toISOString(),
      actorName: doc.actorName,
      type: doc.type,
      amount: doc.amount,
      message: doc.message,
    };
  }

  /** Gömülü customers.transactions → ledger_entries. Idempotent (ayni id). */
  async migrateEmbeddedTransactions(): Promise<void> {
    const cursor = this.customers().find({
      'transactions.0': { $exists: true },
    });

    let migrated = 0;

    for await (const customer of cursor) {
      for (const txn of customer.transactions ?? []) {
        // Eski kayitlarda iptal yok; tip daraltilmis olabilir.
        const type = txn.type;
        if (
          type !== 'tahsilat' &&
          type !== 'odeme' &&
          type !== 'fatura' &&
          type !== 'iptal'
        ) {
          continue;
        }

        try {
          await this.post({
            organizationId: customer.organizationId,
            customerId: customer._id,
            type,
            amount: txn.amount,
            currency: resolveCurrency(customer.currency),
            actorName: txn.actorName,
            source: 'manual',
            id: txn.id,
            at: txn.at,
            message: txn.message,
            skipBalance: true,
          });
          migrated += 1;
        } catch (error) {
          this.logger.warn(
            `Ledger migrate atlandi (${txn.id}): ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }

    if (migrated > 0) {
      this.logger.log(`Ledger migrate: ${migrated} hareket aktarıldı`);
    }
  }

  private async reverseQuoteFatura(
    open: LedgerEntryDocument,
    actorName: string,
    workOrderCode: string,
  ): Promise<void> {
    await this.post({
      organizationId: open.organizationId,
      customerId: open.customerId,
      type: 'iptal',
      amount: open.amount,
      actorName,
      source: 'quote_reversal',
      workOrderId: open.workOrderId,
      quoteId: open.quoteId,
      reversesEntryId: open.id,
      message: `${TRANSACTION_TYPE_LABELS.iptal}: ${formatMoney(open.amount, resolveCurrency(open.currency))} — ${workOrderCode} teklif değişikliği`,
    });

    await this.collection().updateOne(
      { _id: open._id },
      { $set: { status: 'reversed' } },
    );
  }

  private newEntryId(): string {
    return `at-${randomBytes(4).toString('hex')}`;
  }
}
