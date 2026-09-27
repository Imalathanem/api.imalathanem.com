import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Filter, MongoServerError, ObjectId } from 'mongodb';
import {
  formatQuantityTr,
  STOCK_MOVEMENT_LABELS,
  STOCK_UNIT_LABELS,
  StockUnit,
} from '../common/stock/stock.constants';
import {
  normalizeStockUnitPrices,
  resolveStockUnitPrices,
} from '../common/stock/stock-unit-prices.utils';
import { resolvePagination } from '../common/pagination/pagination';
import { DatabaseService } from '../database/database.service';
import { STOCK_COLLECTION } from './documents/stock.document';
import {
  AddStockMovementInput,
  CreateStockInput,
  StockDocument,
  StockListFilters,
  StockResponse,
  StockStatsResponse,
  UpdateStockInput,
} from './types/stock.types';

const DUPLICATE_KEY_ERROR = 11000;
const CODE_RETRY_LIMIT = 5;

@Injectable()
export class StockService {
  constructor(private readonly databaseService: DatabaseService) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<StockDocument>(STOCK_COLLECTION);
  }

  private baseFilter(organizationId: ObjectId): Filter<StockDocument> {
    return { organizationId, deletedAt: null };
  }

  async list(
    organizationId: ObjectId,
    filters: StockListFilters = {},
  ): Promise<{ docs: StockDocument[]; total: number }> {
    const query = this.baseFilter(organizationId);

    // Ton saklanmadığı için quantity/minLevel karşılaştırması $expr ile yapılır.
    const tone = filters.tone ?? 'hepsi';
    if (tone === 'tukendi') {
      query.quantity = { $lte: 0 };
    } else if (tone === 'kritik') {
      query.quantity = { $gt: 0 };
      query.$expr = { $lte: ['$quantity', '$minLevel'] };
    } else if (tone === 'yeterli') {
      query.$expr = { $gt: ['$quantity', '$minLevel'] };
    }

    const search = filters.search?.trim();
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = { $regex: escaped, $options: 'i' };
      query.$or = [
        { code: regex },
        { name: regex },
        { sku: regex },
        { location: regex },
      ];
    }

    const sort = filters.sort ?? 'yeni';
    let sortSpec: Record<string, 1 | -1> = { updatedAt: -1 };
    if (sort === 'ad') {
      sortSpec = { name: 1 };
    } else if (sort === 'miktar') {
      sortSpec = { quantity: 1 };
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

  async getStats(organizationId: ObjectId): Promise<StockStatsResponse> {
    const docs = await this.collection()
      .find(this.baseFilter(organizationId), {
        projection: { quantity: 1, minLevel: 1 },
      })
      .toArray();

    return {
      total: docs.length,
      critical: docs.filter(
        (doc) => doc.quantity > 0 && doc.quantity <= doc.minLevel,
      ).length,
      empty: docs.filter((doc) => doc.quantity <= 0).length,
    };
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<StockDocument> {
    const doc = await this.collection().findOne({ _id: id });

    if (!doc || !doc.organizationId.equals(organizationId) || doc.deletedAt) {
      throw new NotFoundException('Stok kartı bulunamadı');
    }

    return doc;
  }

  async create(input: CreateStockInput): Promise<StockDocument> {
    this.assertUnitAllowed(input.unit, input.units);

    const now = new Date();

    for (let attempt = 0; attempt < CODE_RETRY_LIMIT; attempt += 1) {
      const doc: StockDocument = {
        _id: new ObjectId(),
        organizationId: input.organizationId,
        code: await this.nextCode(input.organizationId),
        name: input.name.trim(),
        sku: input.sku.trim(),
        quantity: input.quantity,
        unit: input.unit,
        units: input.units,
        minLevel: input.minLevel,
        location: input.location.trim(),
        note: input.note?.trim() || null,
        unitPrices: normalizeStockUnitPrices(input.units, input.unitPrices),
        movements: [
          {
            id: this.newMovementId(),
            at: now,
            actorName: input.actorName,
            type: 'created',
            quantity: input.quantity,
            message: `Stok kartı açıldı: ${formatQuantityTr(input.quantity)} ${
              STOCK_UNIT_LABELS[input.unit]
            }`,
          },
        ],
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await this.collection().insertOne(doc);
        return doc;
      } catch (error) {
        // SKU çakışması kullanıcı hatası; kod çakışması yeniden denenir.
        if (this.isDuplicateOn(error, 'sku')) {
          throw new ConflictException('Bu stok kodu (SKU) zaten kullanılıyor');
        }

        if (
          this.isDuplicateOn(error, 'code') &&
          attempt < CODE_RETRY_LIMIT - 1
        ) {
          continue;
        }

        throw error;
      }
    }

    throw new Error('Stok kodu üretilemedi');
  }

  async update(
    organizationId: ObjectId,
    id: ObjectId,
    input: UpdateStockInput,
  ): Promise<StockDocument> {
    const changes: Partial<StockDocument> = { updatedAt: new Date() };

    // Birim alanlari birbirine bagli: biri degisiyorsa ikisi de kayittaki
    // guncel degerle birlikte dogrulanmali. Tek alan gonderilen istekte de
    // "takip birimi listede yok" durumu olusmasin diye once mevcut kayit okunur.
    if (input.unit !== undefined || input.units !== undefined) {
      const current = await this.findById(organizationId, id);
      const units =
        input.units ?? (current.units?.length ? current.units : [current.unit]);
      const unit = input.unit ?? current.unit;

      this.assertUnitAllowed(unit, units);
      changes.unit = unit;
      changes.units = units;
    }

    if (input.name !== undefined) {
      changes.name = input.name.trim();
    }
    if (input.sku !== undefined) {
      changes.sku = input.sku.trim();
    }
    if (input.minLevel !== undefined) {
      changes.minLevel = input.minLevel;
    }
    if (input.location !== undefined) {
      changes.location = input.location.trim();
    }
    if (input.note !== undefined) {
      changes.note = input.note?.trim() || null;
    }
    if (input.unitPrices !== undefined || input.units !== undefined) {
      const current = await this.findById(organizationId, id);
      const units =
        input.units ?? (current.units?.length ? current.units : [current.unit]);
      const prices =
        input.unitPrices ??
        resolveStockUnitPrices({
          unit: current.unit,
          units: current.units,
          unitPrices: current.unitPrices,
          unitPrice: current.unitPrice,
        });
      changes.unitPrices = normalizeStockUnitPrices(units, prices);
    }

    try {
      const result = await this.collection().findOneAndUpdate(
        { _id: id, organizationId, deletedAt: null },
        { $set: changes },
        { returnDocument: 'after' },
      );

      if (!result) {
        throw new NotFoundException('Stok kartı bulunamadı');
      }

      return result;
    } catch (error) {
      if (this.isDuplicateOn(error, 'sku')) {
        throw new ConflictException('Bu stok kodu (SKU) zaten kullanılıyor');
      }
      throw error;
    }
  }

  async softDelete(organizationId: ObjectId, id: ObjectId): Promise<void> {
    const now = new Date();
    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      { $set: { deletedAt: now, updatedAt: now } },
    );

    if (!result) {
      throw new NotFoundException('Stok kartı bulunamadı');
    }
  }

  async addMovement(
    organizationId: ObjectId,
    id: ObjectId,
    input: AddStockMovementInput,
  ): Promise<StockDocument> {
    const now = new Date();
    const isOutbound = input.type === 'cikis';
    const delta = isOutbound ? -input.quantity : input.quantity;

    const filter: Filter<StockDocument> = {
      _id: id,
      organizationId,
      deletedAt: null,
    };

    // Yetersiz stok kontrolü filtrenin içinde: önce oku-sonra yaz yarışı olmaz.
    if (isOutbound) {
      filter.quantity = { $gte: input.quantity };
    }

    const note = input.note?.trim();
    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $inc: { quantity: delta },
        $set: { updatedAt: now },
        $push: {
          movements: {
            $each: [
              {
                id: this.newMovementId(),
                at: now,
                actorName: input.actorName,
                type: input.type,
                quantity: input.quantity,
                message: `${STOCK_MOVEMENT_LABELS[input.type]}: ${formatQuantityTr(
                  input.quantity,
                )}${note ? ` — ${note}` : ''}`,
              },
            ],
            $position: 0,
          },
        },
      },
      { returnDocument: 'after' },
    );

    if (result) {
      return result;
    }

    // Filtre tutmadı: kart yok mu, yoksa stok mu yetmedi?
    const current = await this.findById(organizationId, id);
    throw new BadRequestException(
      `Yetersiz stok. Mevcut: ${formatQuantityTr(current.quantity)} ${
        STOCK_UNIT_LABELS[current.unit]
      }`,
    );
  }

  toResponse(doc: StockDocument): StockResponse {
    const units = doc.units?.length ? doc.units : [doc.unit];
    const unitPrices = resolveStockUnitPrices({
      unit: doc.unit,
      units: doc.units,
      unitPrices: doc.unitPrices,
      unitPrice: doc.unitPrice,
    });

    return {
      id: doc._id.toHexString(),
      code: doc.code,
      name: doc.name,
      sku: doc.sku,
      quantity: doc.quantity,
      unit: doc.unit,
      // Alan sonradan eklendi: eski kartlarda tek birim vardi.
      units,
      minLevel: doc.minLevel,
      location: doc.location ?? '',
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      note: doc.note,
      unitPrices,
      movements: doc.movements.map((item) => ({
        id: item.id,
        at: item.at.toISOString(),
        actorName: item.actorName,
        type: item.type,
        quantity: item.quantity,
        message: item.message,
      })),
    };
  }

  /** Stok takip birimi, urunun secilebilir birimleri arasinda olmak zorunda. */
  private assertUnitAllowed(unit: StockUnit, units: StockUnit[]): void {
    if (!units.includes(unit)) {
      throw new BadRequestException(
        `Stok takip birimi (${STOCK_UNIT_LABELS[unit]}) seçilen birimler arasında olmalı`,
      );
    }
  }

  private async nextCode(organizationId: ObjectId): Promise<string> {
    const latest = await this.collection()
      .find({ organizationId })
      .project<{ code: string }>({ code: 1 })
      .sort({ code: -1 })
      .limit(1)
      .toArray();

    const match = /SK-(\d+)$/.exec(latest[0]?.code ?? '');
    const next = (match ? Number(match[1]) : 0) + 1;

    return `SK-${String(next).padStart(4, '0')}`;
  }

  /** İki unique index var (code ve sku); hangisinin çakıştığını ayırt eder. */
  private isDuplicateOn(error: unknown, field: 'code' | 'sku'): boolean {
    return (
      error instanceof MongoServerError &&
      error.code === DUPLICATE_KEY_ERROR &&
      Boolean(error.keyPattern?.[field])
    );
  }

  private newMovementId(): string {
    return `sm-${randomBytes(4).toString('hex')}`;
  }
}
