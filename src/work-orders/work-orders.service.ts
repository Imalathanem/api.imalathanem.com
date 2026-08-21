import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Filter, ObjectId } from 'mongodb';
import { randomBytes } from 'crypto';
import {
  nextWorkOrderStatus,
  progressForStatus,
  WORK_ORDER_STATUS_LABELS,
  WorkOrderStatus,
} from '../common/work-order/work-order.constants';
import { DatabaseService } from '../database/database.service';
import { WORK_ORDERS_COLLECTION } from './documents/work-order.document';
import {
  CreateWorkOrderInput,
  WorkOrderDocument,
  WorkOrderListFilters,
  WorkOrderResponse,
  WorkOrderStatsResponse,
} from './types/work-order.types';

@Injectable()
export class WorkOrdersService {
  constructor(private readonly databaseService: DatabaseService) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<WorkOrderDocument>(WORK_ORDERS_COLLECTION);
  }

  async list(
    organizationId: ObjectId,
    filters: WorkOrderListFilters = {},
  ): Promise<WorkOrderDocument[]> {
    const query: Filter<WorkOrderDocument> = { organizationId };
    const status = filters.status ?? 'hepsi';

    if (status !== 'hepsi') {
      query.status = status;
    }

    if (filters.customerId) {
      query.customerId = filters.customerId;
    }

    const search = filters.search?.trim();
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = { $regex: escaped, $options: 'i' };
      query.$or = [
        { code: regex },
        { customerName: regex },
        { productName: regex },
      ];
    }

    const sort = filters.sort ?? 'yeni';
    let sortSpec: Record<string, 1 | -1> = { createdAt: -1 };
    if (sort === 'termin') {
      sortSpec = { dueDate: 1 };
    } else if (sort === 'durum') {
      sortSpec = { status: 1, createdAt: -1 };
    }

    let cursor = this.collection().find(query).sort(sortSpec);

    if (filters.limit !== undefined) {
      cursor = cursor.limit(filters.limit);
    }

    const docs = await cursor.toArray();

    if (sort === 'durum') {
      const order: WorkOrderStatus[] = [
        'bekliyor',
        'uretimde',
        'sevkiyatta',
        'tamamlandi',
      ];
      return docs.sort(
        (a, b) => order.indexOf(a.status) - order.indexOf(b.status),
      );
    }

    return docs;
  }

  async getStats(organizationId: ObjectId): Promise<WorkOrderStatsResponse> {
    const docs = await this.collection()
      .find({ organizationId }, { projection: { status: 1 } })
      .toArray();

    return {
      open: docs.filter((doc) => doc.status !== 'tamamlandi').length,
      running: docs.filter((doc) => doc.status === 'uretimde').length,
      shipping: docs.filter((doc) => doc.status === 'sevkiyatta').length,
      completed: docs.filter((doc) => doc.status === 'tamamlandi').length,
    };
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<WorkOrderDocument> {
    const doc = await this.collection().findOne({ _id: id });

    if (!doc || !doc.organizationId.equals(organizationId)) {
      throw new NotFoundException('İş emri bulunamadı');
    }

    return doc;
  }

  async create(input: CreateWorkOrderInput): Promise<WorkOrderDocument> {
    const now = new Date();
    const code = await this.nextCode(input.organizationId, now.getFullYear());

    const doc: WorkOrderDocument = {
      _id: new ObjectId(),
      organizationId: input.organizationId,
      code,
      customerId: input.customerId,
      customerName: input.customerName.trim(),
      productName: input.productName.trim(),
      quantity: input.quantity,
      unit: input.unit,
      status: 'bekliyor',
      progress: 0,
      dueDate: input.dueDate,
      assigneeName: input.assigneeName?.trim() || null,
      note: input.note?.trim() || null,
      activity: [
        {
          id: this.newActivityId(),
          at: now,
          actorName: input.actorName,
          type: 'created',
          message: 'İş emri oluşturuldu',
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    await this.collection().insertOne(doc);
    return doc;
  }

  async updateStatus(
    organizationId: ObjectId,
    id: ObjectId,
    status: WorkOrderStatus,
    actorName: string,
  ): Promise<WorkOrderDocument> {
    const current = await this.findById(organizationId, id);
    const expected = nextWorkOrderStatus(current.status);

    if (!expected || expected !== status) {
      throw new BadRequestException(
        expected
          ? `Sonraki geçerli durum: ${WORK_ORDER_STATUS_LABELS[expected]}`
          : 'Bu iş emri için ilerletilecek durum yok',
      );
    }

    const now = new Date();
    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId },
      {
        $set: {
          status,
          progress: progressForStatus(status, current.progress),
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
                message: `Durum: ${WORK_ORDER_STATUS_LABELS[status]}`,
              },
            ],
            $position: 0,
          },
        },
      },
      { returnDocument: 'after' },
    );

    if (!result) {
      throw new NotFoundException('İş emri bulunamadı');
    }

    return result;
  }

  /**
   * Bagli modullerin (uretim, sevkiyat) is emrini ileri tasimasi icin.
   * updateStatus'un aksine tek adim sartı aranmaz; ama asla geri gitmez.
   */
  async syncStatus(
    organizationId: ObjectId,
    id: ObjectId,
    status: WorkOrderStatus,
    actorName: string,
    reason: string,
  ): Promise<void> {
    const current = await this.collection().findOne({
      _id: id,
      organizationId,
    });

    if (!current) {
      return;
    }

    const flow: WorkOrderStatus[] = [
      'bekliyor',
      'uretimde',
      'sevkiyatta',
      'tamamlandi',
    ];

    // Geriye donus yok: zaten daha ileri bir durumdaysa dokunma.
    if (flow.indexOf(status) <= flow.indexOf(current.status)) {
      return;
    }

    const now = new Date();
    await this.collection().updateOne(
      { _id: id, organizationId },
      {
        $set: {
          status,
          progress: progressForStatus(status, current.progress),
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
                message: `Durum: ${WORK_ORDER_STATUS_LABELS[status]} (${reason})`,
              },
            ],
            $position: 0,
          },
        },
      },
    );
  }

  toResponse(doc: WorkOrderDocument): WorkOrderResponse {
    return {
      id: doc._id.toHexString(),
      code: doc.code,
      customerId: doc.customerId?.toHexString() ?? null,
      customerName: doc.customerName,
      productName: doc.productName,
      quantity: doc.quantity,
      unit: doc.unit,
      status: doc.status,
      progress: doc.progress,
      dueDate: doc.dueDate.toISOString(),
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      assigneeName: doc.assigneeName,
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
    const prefix = `İE-${year}-`;
    const latest = await this.collection()
      .find({ organizationId, code: { $regex: `^İE-${year}-` } })
      .project({ code: 1 })
      .toArray();

    const maxSuffix = latest.reduce((acc, doc) => {
      const match = /İE-\d{4}-(\d+)$/.exec(doc.code);
      return match ? Math.max(acc, Number(match[1])) : acc;
    }, 0);

    return `${prefix}${String(maxSuffix + 1).padStart(4, '0')}`;
  }

  private newActivityId(): string {
    return `a-${randomBytes(4).toString('hex')}`;
  }
}
