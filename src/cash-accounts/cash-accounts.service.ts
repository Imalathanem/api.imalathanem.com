import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { ClientSession, Filter, ObjectId } from 'mongodb';
import { resolvePagination } from '../common/pagination/pagination';
import { DatabaseService } from '../database/database.service';
import {
  CASH_ACCOUNTS_COLLECTION,
  CASH_MOVEMENTS_COLLECTION,
} from './documents/cash-account.document';
import {
  CashAccountDocument,
  CashAccountResponse,
  CashMovementDocument,
  CashMovementResponse,
  CreateCashAccountInput,
  MovementFilters,
  PostMovementInput,
  TransferInput,
} from './types/cash-account.types';

@Injectable()
export class CashAccountsService {
  constructor(private readonly databaseService: DatabaseService) {}

  private accounts() {
    return this.databaseService
      .getCatalogDb()
      .collection<CashAccountDocument>(CASH_ACCOUNTS_COLLECTION);
  }

  private movementsCollection() {
    return this.databaseService
      .getCatalogDb()
      .collection<CashMovementDocument>(CASH_MOVEMENTS_COLLECTION);
  }

  /**
   * Kullanici hic hesap tanimlamadan tahsilat alabilsin diye. Es zamanli iki
   * ilk istekte (organizationId, isDefault) kismi tekil indexi ikinci kasayi engeller.
   */
  async ensureDefault(organizationId: ObjectId): Promise<void> {
    const exists = await this.accounts().countDocuments(
      { organizationId },
      { limit: 1 },
    );
    if (exists > 0) return;

    const now = new Date();
    await this.accounts().updateOne(
      { organizationId, isDefault: true },
      {
        $setOnInsert: {
          kind: 'kasa',
          name: 'Kasa',
          currency: 'TRY',
          iban: null,
          balance: 0,
          archivedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
  }

  async list(
    organizationId: ObjectId,
    includeArchived: boolean,
  ): Promise<CashAccountDocument[]> {
    return this.accounts()
      .find({
        organizationId,
        ...(includeArchived ? {} : { archivedAt: null }),
      })
      .sort({ createdAt: 1 })
      .toArray();
  }

  async findActive(
    organizationId: ObjectId,
    id: ObjectId,
    session?: ClientSession,
  ): Promise<CashAccountDocument> {
    const account = await this.accounts().findOne(
      { _id: id, organizationId, archivedAt: null },
      { session },
    );
    if (!account) {
      throw new NotFoundException('Kasa/banka hesabı bulunamadı');
    }
    return account;
  }

  async create(input: CreateCashAccountInput): Promise<CashAccountDocument> {
    return this.databaseService.withTransaction(async (session) => {
      const now = new Date();
      const doc: CashAccountDocument = {
        _id: new ObjectId(),
        organizationId: input.organizationId,
        kind: input.kind,
        name: input.name.trim(),
        currency: input.currency,
        iban: input.iban,
        balance: 0,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await this.accounts().insertOne(doc, { session });

      if (input.openingBalance > 0) {
        await this.postMovement({
          organizationId: input.organizationId,
          accountId: doc._id,
          at: now,
          type: 'acilis',
          amount: input.openingBalance,
          note: 'Açılış bakiyesi',
          actorName: input.actorName,
          session,
        });
        doc.balance = input.openingBalance;
      }
      return doc;
    });
  }

  async update(
    organizationId: ObjectId,
    id: ObjectId,
    input: { name?: string; iban?: string | null },
  ): Promise<CashAccountDocument> {
    const set: Partial<CashAccountDocument> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name.trim();
    if (input.iban !== undefined) set.iban = input.iban || null;

    const updated = await this.accounts().findOneAndUpdate(
      { _id: id, organizationId, archivedAt: null },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new NotFoundException('Kasa/banka hesabı bulunamadı');
    }
    return updated;
  }

  async archive(organizationId: ObjectId, id: ObjectId): Promise<void> {
    const account = await this.findActive(organizationId, id);
    if (account.balance !== 0) {
      throw new BadRequestException(
        'Bakiyesi sıfır olmayan hesap arşivlenemez',
      );
    }
    await this.accounts().updateOne(
      { _id: id, organizationId, balance: 0 },
      { $set: { archivedAt: new Date(), updatedAt: new Date() } },
    );
  }

  async movements(
    organizationId: ObjectId,
    accountId: ObjectId,
    filters: MovementFilters,
  ): Promise<{ docs: CashMovementDocument[]; total: number }> {
    const query: Filter<CashMovementDocument> = { organizationId, accountId };
    if (filters.from || filters.to) {
      query.at = {
        ...(filters.from ? { $gte: filters.from } : {}),
        ...(filters.to ? { $lte: filters.to } : {}),
      };
    }
    const { skip, pageSize } = resolvePagination(filters);
    const [docs, total] = await Promise.all([
      this.movementsCollection()
        .find(query)
        .sort({ at: -1, createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .toArray(),
      this.movementsCollection().countDocuments(query),
    ]);
    return { docs, total };
  }

  /** Hareket + bakiye. Cagiran transaction veriyorsa onun icinde calisir. */
  async postMovement(input: PostMovementInput): Promise<CashMovementDocument> {
    const session = input.session;
    const doc: CashMovementDocument = {
      _id: new ObjectId(),
      organizationId: input.organizationId,
      accountId: input.accountId,
      at: input.at,
      type: input.type,
      amount: input.amount,
      paymentId: input.paymentId ?? null,
      transferId: input.transferId ?? null,
      note: input.note ?? null,
      status: 'posted',
      reversesMovementId: null,
      actorName: input.actorName,
      createdAt: new Date(),
    };

    await this.movementsCollection().insertOne(doc, { session });
    const updated = await this.accounts().updateOne(
      {
        _id: input.accountId,
        organizationId: input.organizationId,
        archivedAt: null,
      },
      { $inc: { balance: input.amount }, $set: { updatedAt: new Date() } },
      { session },
    );
    if (updated.matchedCount === 0) {
      if (!session) {
        await this.movementsCollection().deleteOne({ _id: doc._id });
      }
      throw new NotFoundException('Kasa/banka hesabı bulunamadı');
    }
    return doc;
  }

  async reverseMovement(
    organizationId: ObjectId,
    movementId: ObjectId,
    actorName: string,
    session: ClientSession,
  ): Promise<CashMovementDocument> {
    const marked = await this.movementsCollection().findOneAndUpdate(
      { _id: movementId, organizationId, status: 'posted' },
      { $set: { status: 'reversed' } },
      { session },
    );
    if (!marked) {
      throw new ConflictException('Kasa hareketi zaten iptal edilmiş');
    }

    const reversal: CashMovementDocument = {
      _id: new ObjectId(),
      organizationId,
      accountId: marked.accountId,
      at: new Date(),
      type: 'duzeltme',
      amount: -marked.amount,
      paymentId: marked.paymentId,
      transferId: marked.transferId,
      note: 'İptal',
      status: 'posted',
      reversesMovementId: marked._id,
      actorName,
      createdAt: new Date(),
    };
    await this.movementsCollection().insertOne(reversal, { session });
    // Arsivlenmis hesapta da bakiye duzelmeli: archivedAt filtresi yok.
    await this.accounts().updateOne(
      { _id: marked.accountId, organizationId },
      { $inc: { balance: reversal.amount }, $set: { updatedAt: new Date() } },
      { session },
    );
    return reversal;
  }

  async transfer(input: TransferInput): Promise<void> {
    if (input.fromAccountId.equals(input.toAccountId)) {
      throw new BadRequestException('Aynı hesaba virman yapılamaz');
    }
    const [from, to] = await Promise.all([
      this.findActive(input.organizationId, input.fromAccountId),
      this.findActive(input.organizationId, input.toAccountId),
    ]);
    if (from.currency !== to.currency) {
      throw new BadRequestException(
        'Farklı para birimli hesaplar arasında virman yapılamaz',
      );
    }

    const transferId = `vr-${randomBytes(4).toString('hex')}`;
    await this.databaseService.withTransaction(async (session) => {
      const base = {
        organizationId: input.organizationId,
        at: input.at,
        transferId,
        note: input.note,
        actorName: input.actorName,
        session,
      };
      await this.postMovement({
        ...base,
        accountId: from._id,
        type: 'virman_cikis',
        amount: -input.amount,
      });
      await this.postMovement({
        ...base,
        accountId: to._id,
        type: 'virman_giris',
        amount: input.amount,
      });
    });
  }

  toResponse(doc: CashAccountDocument): CashAccountResponse {
    return {
      id: doc._id.toHexString(),
      kind: doc.kind,
      name: doc.name,
      currency: doc.currency,
      iban: doc.iban,
      balance: doc.balance,
      archived: doc.archivedAt !== null,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  movementToResponse(doc: CashMovementDocument): CashMovementResponse {
    return {
      id: doc._id.toHexString(),
      accountId: doc.accountId.toHexString(),
      at: doc.at.toISOString(),
      type: doc.type,
      amount: doc.amount,
      paymentId: doc.paymentId?.toHexString() ?? null,
      transferId: doc.transferId,
      note: doc.note,
      status: doc.status,
      actorName: doc.actorName,
    };
  }
}
