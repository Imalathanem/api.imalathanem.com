import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Document, Filter, MongoServerError, ObjectId } from 'mongodb';
import {
  nextShipmentStatus,
  SHIPMENT_STATUS_LABELS,
  ShipmentStatus,
} from '../common/shipping/shipping.constants';
import { resolvePagination } from '../common/pagination/pagination';
import { DatabaseService } from '../database/database.service';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { SHIPMENTS_COLLECTION } from './documents/shipment.document';
import {
  CreateShipmentInput,
  ShipmentDocument,
  ShipmentListFilters,
  ShipmentResponse,
  ShipmentStatsResponse,
  UpdateShipmentInput,
} from './types/shipment.types';

const STATUS_FLOW: ShipmentStatus[] = ['hazirlaniyor', 'yolda', 'teslim'];

const DUPLICATE_KEY_ERROR = 11000;
const CODE_RETRY_LIMIT = 5;

@Injectable()
export class ShippingService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly workOrdersService: WorkOrdersService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<ShipmentDocument>(SHIPMENTS_COLLECTION);
  }

  private baseFilter(organizationId: ObjectId): Filter<ShipmentDocument> {
    return { organizationId, deletedAt: null };
  }

  async list(
    organizationId: ObjectId,
    filters: ShipmentListFilters = {},
  ): Promise<{ docs: ShipmentDocument[]; total: number }> {
    const query = this.baseFilter(organizationId);

    const status = filters.status ?? 'hepsi';
    if (status !== 'hepsi') {
      query.status = status;
    }

    if (filters.customerId) {
      query.customerId = filters.customerId;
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
        { customerName: regex },
        { address: regex },
        { workOrderCode: regex },
        { driverName: regex },
        { vehiclePlate: regex },
      ];
    }

    const sort = filters.sort ?? 'yeni';
    const pagination = resolvePagination(filters);
    const total = await this.collection().countDocuments(query);

    // Durum siralamasi akis sirasina gore; sayfalama ile dogru calissin diye
    // bellekte degil, $indexOfArray ile sunucuda siralanir.
    if (sort === 'durum') {
      const docs = await this.collection()
        .aggregate<ShipmentDocument>([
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

  async getStats(organizationId: ObjectId): Promise<ShipmentStatsResponse> {
    const docs = await this.collection()
      .find(this.baseFilter(organizationId), { projection: { status: 1 } })
      .toArray();

    return {
      preparing: docs.filter((doc) => doc.status === 'hazirlaniyor').length,
      inTransit: docs.filter((doc) => doc.status === 'yolda').length,
      delivered: docs.filter((doc) => doc.status === 'teslim').length,
    };
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<ShipmentDocument> {
    const doc = await this.collection().findOne({ _id: id });

    if (!doc || !doc.organizationId.equals(organizationId) || doc.deletedAt) {
      throw new NotFoundException('Sevkiyat bulunamadı');
    }

    return doc;
  }

  async create(input: CreateShipmentInput): Promise<ShipmentDocument> {
    const now = new Date();

    for (let attempt = 0; attempt < CODE_RETRY_LIMIT; attempt += 1) {
      const doc: ShipmentDocument = {
        _id: new ObjectId(),
        organizationId: input.organizationId,
        code: await this.nextCode(input.organizationId, now.getFullYear()),
        customerId: input.customerId,
        customerName: input.customerName.trim(),
        address: input.address.trim(),
        packageCount: input.packageCount,
        vehiclePlate:
          input.vehiclePlate?.trim().toLocaleUpperCase('tr-TR') || null,
        driverUserId: input.driverUserId,
        driverName: input.driverName,
        status: 'hazirlaniyor',
        dueDate: input.dueDate,
        workOrderId: input.workOrderId,
        workOrderCode: input.workOrderCode,
        note: input.note?.trim() || null,
        activity: [
          {
            id: this.newActivityId(),
            at: now,
            actorName: input.actorName,
            type: 'created',
            message: 'Sevkiyat oluşturuldu',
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

    throw new Error('Sevkiyat kodu üretilemedi');
  }

  async update(
    organizationId: ObjectId,
    id: ObjectId,
    input: UpdateShipmentInput,
  ): Promise<ShipmentDocument> {
    const changes: Partial<ShipmentDocument> = { updatedAt: new Date() };

    if (input.address !== undefined) {
      changes.address = input.address.trim();
    }
    if (input.packageCount !== undefined) {
      changes.packageCount = input.packageCount;
    }
    if (input.dueDate !== undefined) {
      changes.dueDate = input.dueDate;
    }
    if (input.vehiclePlate !== undefined) {
      changes.vehiclePlate =
        input.vehiclePlate?.trim().toLocaleUpperCase('tr-TR') || null;
    }
    if (input.driverUserId !== undefined) {
      changes.driverUserId = input.driverUserId;
      changes.driverName = input.driverName ?? null;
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
      throw new NotFoundException('Sevkiyat bulunamadı');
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
      throw new NotFoundException('Sevkiyat bulunamadı');
    }
  }

  async updateStatus(
    organizationId: ObjectId,
    id: ObjectId,
    status: ShipmentStatus,
    actorName: string,
  ): Promise<ShipmentDocument> {
    const current = await this.findById(organizationId, id);
    const expected = nextShipmentStatus(current.status);

    if (!expected || expected !== status) {
      throw new BadRequestException(
        expected
          ? `Sonraki geçerli durum: ${SHIPMENT_STATUS_LABELS[expected]}`
          : 'Bu sevkiyat için ilerletilecek durum yok',
      );
    }

    const now = new Date();
    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      {
        $set: { status, updatedAt: now },
        $push: {
          activity: {
            $each: [
              {
                id: this.newActivityId(),
                at: now,
                actorName,
                type: 'status' as const,
                message: `Durum: ${SHIPMENT_STATUS_LABELS[status]}`,
              },
            ],
            $position: 0,
          },
        },
      },
      { returnDocument: 'after' },
    );

    if (!result) {
      throw new NotFoundException('Sevkiyat bulunamadı');
    }

    // Teslim edildiyse bagli is emri de tamamlanir.
    if (status === 'teslim' && result.workOrderId) {
      await this.workOrdersService.syncStatus(
        organizationId,
        result.workOrderId,
        'tamamlandi',
        actorName,
        `sevkiyat ${result.code}`,
      );
    }

    return result;
  }

  toResponse(doc: ShipmentDocument): ShipmentResponse {
    return {
      id: doc._id.toHexString(),
      code: doc.code,
      customerId: doc.customerId?.toHexString() ?? null,
      customerName: doc.customerName,
      address: doc.address,
      packageCount: doc.packageCount,
      vehiclePlate: doc.vehiclePlate,
      driverUserId: doc.driverUserId?.toHexString() ?? null,
      driverName: doc.driverName,
      status: doc.status,
      dueDate: doc.dueDate.toISOString(),
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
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
    const prefix = `SV-${year}-`;
    const latest = await this.collection()
      .find({ organizationId, code: { $regex: `^${prefix}` } })
      .project<{ code: string }>({ code: 1 })
      .sort({ code: -1 })
      .limit(1)
      .toArray();

    const match = /SV-\d{4}-(\d+)$/.exec(latest[0]?.code ?? '');
    const next = (match ? Number(match[1]) : 0) + 1;

    return `${prefix}${String(next).padStart(4, '0')}`;
  }

  private newActivityId(): string {
    return `sa-${randomBytes(4).toString('hex')}`;
  }
}
