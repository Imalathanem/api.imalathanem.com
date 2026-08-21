import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Document, Filter, MongoServerError, ObjectId } from 'mongodb';
import {
  nextProductionStatus,
  PRODUCTION_STATUS_LABELS,
  progressForProductionStatus,
  ProductionStatus,
} from '../common/production/production.constants';
import { resolvePagination } from '../common/pagination/pagination';
import { DatabaseService } from '../database/database.service';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { PRODUCTION_COLLECTION } from './documents/production.document';
import {
  CreateProductionInput,
  ProductionDocument,
  ProductionListFilters,
  ProductionResponse,
  ProductionStatsResponse,
  UpdateProductionInput,
} from './types/production.types';

const STATUS_FLOW: ProductionStatus[] = [
  'kuyrukta',
  'uretimde',
  'kalite',
  'tamamlandi',
];

const DUPLICATE_KEY_ERROR = 11000;
const CODE_RETRY_LIMIT = 5;

/** Uretim durumu ilerleyince bagli is emri bu duruma tasinir. */
const WORK_ORDER_SYNC: Partial<
  Record<ProductionStatus, 'uretimde' | 'sevkiyatta'>
> = {
  uretimde: 'uretimde',
  tamamlandi: 'sevkiyatta',
};

@Injectable()
export class ProductionService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly workOrdersService: WorkOrdersService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<ProductionDocument>(PRODUCTION_COLLECTION);
  }

  private baseFilter(organizationId: ObjectId): Filter<ProductionDocument> {
    return { organizationId, deletedAt: null };
  }

  async list(
    organizationId: ObjectId,
    filters: ProductionListFilters = {},
  ): Promise<{ docs: ProductionDocument[]; total: number }> {
    const query = this.baseFilter(organizationId);

    const status = filters.status ?? 'hepsi';
    if (status !== 'hepsi') {
      query.status = status;
    }

    if (filters.workOrderId) {
      query.workOrderId = filters.workOrderId;
    }

    const search = filters.search?.trim();
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = { $regex: escaped, $options: 'i' };
      query.$or = [
        { code: regex },
        { productName: regex },
        { workOrderCode: regex },
        { assigneeName: regex },
      ];
    }

    const sort = filters.sort ?? 'yeni';
    const pagination = resolvePagination(filters);
    const total = await this.collection().countDocuments(query);

    // Durum siralamasi akis sirasina gore olmali. Bellekte siralamak
    // sayfalamayi bozar, bu yuzden $indexOfArray ile sunucuda yapilir.
    if (sort === 'durum') {
      const docs = await this.collection()
        .aggregate<ProductionDocument>([
          { $match: query as Document },
          {
            $addFields: {
              statusRank: { $indexOfArray: [STATUS_FLOW, '$status'] },
            },
          },
          { $sort: { statusRank: 1, createdAt: -1 } },
          { $skip: pagination.skip },
          { $limit: filters.limit ?? pagination.pageSize },
          { $unset: 'statusRank' },
        ])
        .toArray();

      return { docs, total };
    }

    const sortSpec: Record<string, 1 | -1> =
      sort === 'termin' ? { dueDate: 1 } : { createdAt: -1 };

    const docs = await this.collection()
      .find(query)
      .sort(sortSpec)
      .skip(pagination.skip)
      .limit(filters.limit ?? pagination.pageSize)
      .toArray();

    return { docs, total };
  }

  async getStats(organizationId: ObjectId): Promise<ProductionStatsResponse> {
    const docs = await this.collection()
      .find(this.baseFilter(organizationId), { projection: { status: 1 } })
      .toArray();

    return {
      queued: docs.filter((doc) => doc.status === 'kuyrukta').length,
      running: docs.filter((doc) => doc.status === 'uretimde').length,
      quality: docs.filter((doc) => doc.status === 'kalite').length,
      completed: docs.filter((doc) => doc.status === 'tamamlandi').length,
    };
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<ProductionDocument> {
    const doc = await this.collection().findOne({ _id: id });

    if (!doc || !doc.organizationId.equals(organizationId) || doc.deletedAt) {
      throw new NotFoundException('Üretim emri bulunamadı');
    }

    return doc;
  }

  async create(input: CreateProductionInput): Promise<ProductionDocument> {
    const now = new Date();

    for (let attempt = 0; attempt < CODE_RETRY_LIMIT; attempt += 1) {
      const doc: ProductionDocument = {
        _id: new ObjectId(),
        organizationId: input.organizationId,
        code: await this.nextCode(input.organizationId, now.getFullYear()),
        productName: input.productName.trim(),
        quantity: input.quantity,
        unit: input.unit,
        status: 'kuyrukta',
        progress: 0,
        dueDate: input.dueDate,
        assigneeName: input.assigneeName?.trim() || null,
        workOrderId: input.workOrderId,
        workOrderCode: input.workOrderCode,
        note: input.note?.trim() || null,
        activity: [
          {
            id: this.newActivityId(),
            at: now,
            actorName: input.actorName,
            type: 'created',
            message: 'Üretim emri oluşturuldu',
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
        const isDuplicateCode =
          error instanceof MongoServerError &&
          error.code === DUPLICATE_KEY_ERROR;

        if (isDuplicateCode && attempt < CODE_RETRY_LIMIT - 1) {
          continue;
        }

        throw error;
      }
    }

    throw new Error('Üretim kodu üretilemedi');
  }

  async update(
    organizationId: ObjectId,
    id: ObjectId,
    input: UpdateProductionInput,
  ): Promise<ProductionDocument> {
    const changes: Partial<ProductionDocument> = { updatedAt: new Date() };

    if (input.productName !== undefined) {
      changes.productName = input.productName.trim();
    }
    if (input.quantity !== undefined) {
      changes.quantity = input.quantity;
    }
    if (input.unit !== undefined) {
      changes.unit = input.unit;
    }
    if (input.dueDate !== undefined) {
      changes.dueDate = input.dueDate;
    }
    if (input.assigneeName !== undefined) {
      changes.assigneeName = input.assigneeName?.trim() || null;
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
      throw new NotFoundException('Üretim emri bulunamadı');
    }

    return result;
  }

  async softDelete(organizationId: ObjectId, id: ObjectId): Promise<void> {
    const now = new Date();
    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      { $set: { deletedAt: now, updatedAt: now } },
    );

    if (!result) {
      throw new NotFoundException('Üretim emri bulunamadı');
    }
  }

  async updateStatus(
    organizationId: ObjectId,
    id: ObjectId,
    status: ProductionStatus,
    actorName: string,
  ): Promise<ProductionDocument> {
    const current = await this.findById(organizationId, id);
    const expected = nextProductionStatus(current.status);

    if (!expected || expected !== status) {
      throw new BadRequestException(
        expected
          ? `Sonraki geçerli durum: ${PRODUCTION_STATUS_LABELS[expected]}`
          : 'Bu üretim emri için ilerletilecek durum yok',
      );
    }

    const now = new Date();
    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      {
        $set: {
          status,
          progress: progressForProductionStatus(status, current.progress),
          updatedAt: now,
        },
        $push: {
          activity: {
            $each: [
              {
                id: this.newActivityId(),
                at: now,
                actorName,
                type: 'status' as const,
                message: `Durum: ${PRODUCTION_STATUS_LABELS[status]}`,
              },
            ],
            $position: 0,
          },
        },
      },
      { returnDocument: 'after' },
    );

    if (!result) {
      throw new NotFoundException('Üretim emri bulunamadı');
    }

    await this.syncWorkOrder(organizationId, result, status, actorName);

    return result;
  }

  /** Bagli is emrini uretim durumuna gore ileri tasir. Bagsizsa hicbir sey yapmaz. */
  private async syncWorkOrder(
    organizationId: ObjectId,
    doc: ProductionDocument,
    status: ProductionStatus,
    actorName: string,
  ): Promise<void> {
    const target = WORK_ORDER_SYNC[status];

    if (!doc.workOrderId || !target) {
      return;
    }

    await this.workOrdersService.syncStatus(
      organizationId,
      doc.workOrderId,
      target,
      actorName,
      `üretim ${doc.code}`,
    );
  }

  toResponse(doc: ProductionDocument): ProductionResponse {
    return {
      id: doc._id.toHexString(),
      code: doc.code,
      productName: doc.productName,
      quantity: doc.quantity,
      unit: doc.unit,
      status: doc.status,
      progress: doc.progress,
      dueDate: doc.dueDate.toISOString(),
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      assigneeName: doc.assigneeName,
      workOrderId: doc.workOrderId?.toHexString() ?? null,
      workOrderCode: doc.workOrderCode,
      note: doc.note,
      activity: doc.activity.map((item) => ({
        id: item.id,
        at: item.at.toISOString(),
        actorName: item.actorName,
        type: item.type,
        message: item.message,
      })),
    };
  }

  private async nextCode(
    organizationId: ObjectId,
    year: number,
  ): Promise<string> {
    const prefix = `ÜR-${year}-`;
    const latest = await this.collection()
      .find({ organizationId, code: { $regex: `^${prefix}` } })
      .project<{ code: string }>({ code: 1 })
      .sort({ code: -1 })
      .limit(1)
      .toArray();

    const match = /ÜR-\d{4}-(\d+)$/.exec(latest[0]?.code ?? '');
    const next = (match ? Number(match[1]) : 0) + 1;

    return `${prefix}${String(next).padStart(4, '0')}`;
  }

  private newActivityId(): string {
    return `pa-${randomBytes(4).toString('hex')}`;
  }
}
