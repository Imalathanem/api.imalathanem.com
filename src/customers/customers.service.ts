import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Filter, MongoServerError, ObjectId } from 'mongodb';
import { resolvePagination } from '../common/pagination/pagination';
import { resolveCurrency } from '../common/customer/customer.constants';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from '../ledger/ledger.service';
import { CUSTOMERS_COLLECTION } from './documents/customer.document';
import {
  AddTransactionInput,
  CreateCustomerInput,
  CustomerDocument,
  CustomerListFilters,
  CustomerResponse,
  CustomerStatsResponse,
  CustomerTransactionResponse,
  CurrencyTotals,
  UpdateCustomerInput,
} from './types/customer.types';

const DUPLICATE_KEY_ERROR = 11000;
const CODE_RETRY_LIMIT = 5;

@Injectable()
export class CustomersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly ledgerService: LedgerService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION);
  }

  /** Silinmemiş kayıtlar için taban filtre. Her sorgu organizationId ile sınırlı. */
  private baseFilter(organizationId: ObjectId): Filter<CustomerDocument> {
    return { organizationId, deletedAt: null };
  }

  async list(
    organizationId: ObjectId,
    filters: CustomerListFilters = {},
  ): Promise<{ docs: CustomerDocument[]; total: number }> {
    const query = this.baseFilter(organizationId);

    const type = filters.type ?? 'hepsi';
    if (type !== 'hepsi') {
      query.type = type;
    }

    const tone = filters.tone ?? 'hepsi';
    if (tone === 'alacakli') {
      query.balance = { $gt: 0 };
    } else if (tone === 'borclu') {
      query.balance = { $lt: 0 };
    } else if (tone === 'dengede') {
      query.balance = 0;
    }

    const search = filters.search?.trim();
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = { $regex: escaped, $options: 'i' };
      query.$or = [
        { code: regex },
        { name: regex },
        { city: regex },
        { phone: regex },
        { taxNumber: regex },
      ];
    }

    const sort = filters.sort ?? 'yeni';
    let sortSpec: Record<string, 1 | -1> = { updatedAt: -1 };
    if (sort === 'ad') {
      sortSpec = { name: 1 };
    } else if (sort === 'bakiye') {
      sortSpec = { balance: -1 };
    }

    const pagination = resolvePagination(filters);
    const total = await this.collection().countDocuments(query);

    const docs = await this.collection()
      .find(query, { collation: { locale: 'tr' } })
      .sort(sortSpec)
      .skip(pagination.skip)
      .limit(filters.limit ?? pagination.pageSize)
      .toArray();

    return { docs, total };
  }

  async getStats(organizationId: ObjectId): Promise<CustomerStatsResponse> {
    const docs = await this.collection()
      .find(this.baseFilter(organizationId), {
        projection: { balance: 1, currency: 1 },
      })
      .toArray();

    const receivableByCurrency: CurrencyTotals = {};
    const payableByCurrency: CurrencyTotals = {};

    for (const doc of docs) {
      const currency = resolveCurrency(doc.currency);
      if (doc.balance > 0) {
        receivableByCurrency[currency] =
          (receivableByCurrency[currency] ?? 0) + doc.balance;
      } else if (doc.balance < 0) {
        payableByCurrency[currency] =
          (payableByCurrency[currency] ?? 0) + Math.abs(doc.balance);
      }
    }

    return {
      total: docs.length,
      receivableByCurrency,
      payableByCurrency,
    };
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<CustomerDocument> {
    const doc = await this.collection().findOne({ _id: id });

    if (!doc || !doc.organizationId.equals(organizationId) || doc.deletedAt) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }

    return doc;
  }

  async create(input: CreateCustomerInput): Promise<CustomerDocument> {
    const now = new Date();

    // Kod üretimi yarış koşuluna açık: unique index çakışmasında yeniden dene.
    for (let attempt = 0; attempt < CODE_RETRY_LIMIT; attempt += 1) {
      const doc: CustomerDocument = {
        _id: new ObjectId(),
        organizationId: input.organizationId,
        code: await this.nextCode(input.organizationId),
        name: input.name.trim(),
        type: input.type,
        currency: input.currency,
        phone: input.phone,
        city: input.city,
        address: input.address,
        taxOffice: input.taxOffice,
        district: input.district,
        email: input.email,
        paymentTermDays: input.paymentTermDays,
        taxNumber: input.taxNumber,
        balance: 0,
        note: input.note?.trim() || null,
        transactions: [],
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await this.collection().insertOne(doc);
        return doc;
      } catch (error) {
        const isDuplicateCode =
          error instanceof MongoServerError &&
          error.code === DUPLICATE_KEY_ERROR;

        if (isDuplicateCode && attempt < CODE_RETRY_LIMIT - 1) {
          continue;
        }

        throw error;
      }
    }

    throw new Error('Cari kodu üretilemedi');
  }

  async update(
    organizationId: ObjectId,
    id: ObjectId,
    input: UpdateCustomerInput,
  ): Promise<CustomerDocument> {
    const current = await this.findById(organizationId, id);

    if (
      input.currency !== undefined &&
      input.currency !== resolveCurrency(current.currency) &&
      current.balance !== 0
    ) {
      throw new BadRequestException(
        'Bakiye sıfır değilken para birimi değiştirilemez',
      );
    }

    const changes: Partial<CustomerDocument> = { updatedAt: new Date() };

    if (input.name !== undefined) {
      changes.name = input.name.trim();
    }
    if (input.type !== undefined) {
      changes.type = input.type;
    }
    if (input.currency !== undefined) {
      changes.currency = input.currency;
    }
    if (input.phone !== undefined) {
      changes.phone = input.phone;
    }
    if (input.city !== undefined) {
      changes.city = input.city;
    }
    if (input.address !== undefined) {
      changes.address = input.address;
    }
    if (input.taxNumber !== undefined) {
      changes.taxNumber = input.taxNumber;
    }
    if (input.taxOffice !== undefined) {
      changes.taxOffice = input.taxOffice;
    }
    if (input.district !== undefined) {
      changes.district = input.district;
    }
    if (input.email !== undefined) {
      changes.email = input.email;
    }
    if (input.paymentTermDays !== undefined) {
      changes.paymentTermDays = input.paymentTermDays;
    }
    if (input.note !== undefined) {
      changes.note = input.note?.trim() || null;
    }

    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      { $set: changes },
      { returnDocument: 'after' },
    );

    if (!result) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }

    return result;
  }

  /** Soft delete: geçmişteki iş emri referansları kopmasın diye kayıt silinmez. */
  async softDelete(organizationId: ObjectId, id: ObjectId): Promise<void> {
    const now = new Date();
    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      { $set: { deletedAt: now, updatedAt: now } },
    );

    if (!result) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }
  }

  async addTransaction(
    organizationId: ObjectId,
    id: ObjectId,
    input: AddTransactionInput,
  ): Promise<CustomerDocument> {
    await this.ledgerService.post({
      organizationId,
      customerId: id,
      type: input.type,
      amount: input.amount,
      note: input.note,
      actorName: input.actorName,
      source: 'manual',
    });

    return this.findById(organizationId, id);
  }

  async loadTransactions(
    organizationId: ObjectId,
    customerId: ObjectId,
  ): Promise<CustomerTransactionResponse[]> {
    const entries = await this.ledgerService.listByCustomer(
      organizationId,
      customerId,
    );
    return entries.map((entry) => this.ledgerService.toTransactionShape(entry));
  }

  toResponse(
    doc: CustomerDocument,
    transactions: CustomerTransactionResponse[] = [],
  ): CustomerResponse {
    return {
      id: doc._id.toHexString(),
      code: doc.code,
      name: doc.name,
      type: doc.type,
      phone: doc.phone ?? '',
      city: doc.city ?? '',
      // Alanlar sonradan eklendi: eski kayitlarda yok, migration yerine varsayilan.
      address: doc.address ?? '',
      taxOffice: doc.taxOffice ?? '',
      district: doc.district ?? '',
      email: doc.email ?? '',
      paymentTermDays: doc.paymentTermDays ?? null,
      taxNumber: doc.taxNumber ?? '',
      currency: resolveCurrency(doc.currency),
      balance: doc.balance,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      note: doc.note,
      transactions,
    };
  }

  async toResponseWithLedger(
    organizationId: ObjectId,
    doc: CustomerDocument,
  ): Promise<CustomerResponse> {
    const transactions = await this.loadTransactions(organizationId, doc._id);
    return this.toResponse(doc, transactions);
  }

  /** En büyük koda göre bir sonrakini üretir. Çakışma create() içinde yeniden denenir. */
  private async nextCode(organizationId: ObjectId): Promise<string> {
    const latest = await this.collection()
      .find({ organizationId })
      .project<{ code: string }>({ code: 1 })
      .sort({ code: -1 })
      .limit(1)
      .toArray();

    const match = /CR-(\d+)$/.exec(latest[0]?.code ?? '');
    const next = (match ? Number(match[1]) : 0) + 1;

    return `CR-${String(next).padStart(4, '0')}`;
  }
}
