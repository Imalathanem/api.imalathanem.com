import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Document, Filter, MongoServerError, ObjectId } from 'mongodb';
import { randomBytes } from 'crypto';
import { resolvePagination } from '../common/pagination/pagination';
import {
  formatQuoteAmountTr,
  nextWorkOrderStatus,
  progressForStatus,
  QUOTE_DECISION_LABELS,
  QuoteStatus,
  WORK_ORDER_STATUS_LABELS,
  WorkOrderStatus,
} from '../common/work-order/work-order.constants';
import { DatabaseService } from '../database/database.service';
import { WORK_ORDERS_COLLECTION } from './documents/work-order.document';
import {
  AddQuoteInput,
  CreateWorkOrderInput,
  UpdateWorkOrderInput,
  WorkOrderDocument,
  WorkOrderListFilters,
  WorkOrderResponse,
  WorkOrderStatsResponse,
} from './types/work-order.types';

const DUPLICATE_KEY_ERROR = 11000;
const CODE_RETRY_LIMIT = 5;

const STATUS_FLOW: WorkOrderStatus[] = [
  'bekliyor',
  'uretimde',
  'sevkiyatta',
  'tamamlandi',
];

@Injectable()
export class WorkOrdersService {
  constructor(private readonly databaseService: DatabaseService) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<WorkOrderDocument>(WORK_ORDERS_COLLECTION);
  }

  /**
   * deletedAt: null, alan hic yazilmamis eski kayitlari da kapsar —
   * bu yuzden soft delete icin migration gerekmedi.
   */
  private baseFilter(organizationId: ObjectId): Filter<WorkOrderDocument> {
    return { organizationId, deletedAt: null };
  }

  private buildQuery(
    organizationId: ObjectId,
    filters: WorkOrderListFilters,
  ): Filter<WorkOrderDocument> {
    const query = this.baseFilter(organizationId);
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

    return query;
  }

  async list(
    organizationId: ObjectId,
    filters: WorkOrderListFilters = {},
  ): Promise<{ docs: WorkOrderDocument[]; total: number }> {
    const query = this.buildQuery(organizationId, filters);
    const pagination = resolvePagination(filters);
    const sort = filters.sort ?? 'yeni';

    const total = await this.collection().countDocuments(query);

    // Durum siralamasi akis sirasina gore olmali. Sayfalama ile birlikte
    // dogru calismasi icin siralama sunucuda, $indexOfArray ile yapilir.
    if (sort === 'durum') {
      const docs = await this.collection()
        .aggregate<WorkOrderDocument>([
          { $match: query as Document },
          {
            $addFields: {
              statusRank: { $indexOfArray: [STATUS_FLOW, '$status'] },
            },
          },
          { $sort: { statusRank: 1, createdAt: -1 } },
          { $skip: pagination.skip },
          { $limit: pagination.pageSize },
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
      .limit(pagination.pageSize)
      .toArray();

    return { docs, total };
  }

  async getStats(organizationId: ObjectId): Promise<WorkOrderStatsResponse> {
    const docs = await this.collection()
      .find(this.baseFilter(organizationId), { projection: { status: 1 } })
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

    if (!doc || !doc.organizationId.equals(organizationId) || doc.deletedAt) {
      throw new NotFoundException('İş emri bulunamadı');
    }

    return doc;
  }

  async create(input: CreateWorkOrderInput): Promise<WorkOrderDocument> {
    const now = new Date();

    // Kod uretimi yaris kosuluna acik: unique index cakismasinda yeniden dene.
    for (let attempt = 0; attempt < CODE_RETRY_LIMIT; attempt += 1) {
      const doc: WorkOrderDocument = {
        _id: new ObjectId(),
        organizationId: input.organizationId,
        code: await this.nextCode(input.organizationId, now.getFullYear()),
        customerId: input.customerId,
        customerName: input.customerName.trim(),
        productId: input.productId,
        productName: input.productName.trim(),
        quantity: input.quantity,
        unit: input.unit,
        status: 'bekliyor',
        progress: 0,
        dueDate: input.dueDate,
        assigneeName: input.assigneeName?.trim() || null,
        note: input.note?.trim() || null,
        quotes: [],
        approvedQuoteId: null,
        approvedAmount: null,
        activity: [
          {
            id: this.newActivityId(),
            at: now,
            actorName: input.actorName,
            type: 'created',
            message: 'İş emri oluşturuldu',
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

    throw new Error('İş emri kodu üretilemedi');
  }

  async update(
    organizationId: ObjectId,
    id: ObjectId,
    input: UpdateWorkOrderInput,
  ): Promise<WorkOrderDocument> {
    const changes: Partial<WorkOrderDocument> = { updatedAt: new Date() };

    if (input.customerId !== undefined) {
      changes.customerId = input.customerId;
    }
    if (input.customerName !== undefined) {
      changes.customerName = input.customerName.trim();
    }
    if (input.productId !== undefined) {
      changes.productId = input.productId;
    }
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
      throw new NotFoundException('İş emri bulunamadı');
    }

    return result;
  }

  /** Soft delete: uretim/sevkiyat kayitlarinin referansi kopmasin. */
  async softDelete(organizationId: ObjectId, id: ObjectId): Promise<void> {
    const now = new Date();
    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      { $set: { deletedAt: now, updatedAt: now } },
    );

    if (!result) {
      throw new NotFoundException('İş emri bulunamadı');
    }
  }

  async addNote(
    organizationId: ObjectId,
    id: ObjectId,
    message: string,
    actorName: string,
  ): Promise<WorkOrderDocument> {
    const now = new Date();
    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      {
        $set: { updatedAt: now },
        $push: {
          activity: {
            $each: [
              {
                id: this.newActivityId(),
                at: now,
                actorName,
                type: 'note' as const,
                message: message.trim(),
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
      { _id: id, organizationId, deletedAt: null },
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
   * updateStatus'un aksine tek adim sarti aranmaz; ama asla geri gitmez.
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
      deletedAt: null,
    });

    if (!current) {
      return;
    }

    // Geriye donus yok: zaten daha ileri bir durumdaysa dokunma.
    if (STATUS_FLOW.indexOf(status) <= STATUS_FLOW.indexOf(current.status)) {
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
      // Alan sonradan eklendi: serbest metinli eski kayitlarda yok.
      productId: doc.productId?.toHexString() ?? null,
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
      // Teklif alanlari sonradan eklendi: eski kayitlarda yok.
      quotes: (doc.quotes ?? []).map((item) => ({
        id: item.id,
        no: item.no,
        title: item.title,
        amount: item.amount,
        validUntil: item.validUntil ? item.validUntil.toISOString() : null,
        note: item.note,
        status: item.status,
        createdAt: item.createdAt.toISOString(),
        createdBy: item.createdBy,
        decidedAt: item.decidedAt ? item.decidedAt.toISOString() : null,
        decidedBy: item.decidedBy,
      })),
      approvedQuoteId: doc.approvedQuoteId ?? null,
      approvedAmount: doc.approvedAmount ?? null,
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
      .find({ organizationId, code: { $regex: `^${prefix}` } })
      .project<{ code: string }>({ code: 1 })
      .sort({ code: -1 })
      .limit(1)
      .toArray();

    const match = /İE-\d{4}-(\d+)$/.exec(latest[0]?.code ?? '');
    const next = (match ? Number(match[1]) : 0) + 1;

    return `${prefix}${String(next).padStart(4, '0')}`;
  }

  /**
   * Yeni teklif ekler. Teklif numarasi (`no`) aggregation pipeline icinde
   * dizinin o anki boyutundan uretilir — es zamanli iki ekleme ayni numarayi
   * almaz, once-oku-sonra-yaz yarisi olusmaz.
   */
  async addQuote(
    organizationId: ObjectId,
    id: ObjectId,
    input: AddQuoteInput,
  ): Promise<WorkOrderDocument> {
    const now = new Date();
    const quoteNo = { $add: [{ $size: { $ifNull: ['$quotes', []] } }, 1] };

    // Kullanici metinleri $literal ile sarilir: '$' ile baslayan bir metin
    // aksi halde alan yolu olarak yorumlanir.
    const quote = {
      id: { $literal: this.newQuoteId() },
      no: quoteNo,
      title: { $literal: input.title },
      amount: { $literal: input.amount },
      validUntil: { $literal: input.validUntil },
      note: { $literal: input.note },
      status: { $literal: 'beklemede' },
      createdAt: { $literal: now },
      createdBy: { $literal: input.actorName },
      decidedAt: { $literal: null },
      decidedBy: { $literal: null },
    };

    const activityEntry = {
      id: { $literal: this.newActivityId() },
      at: { $literal: now },
      actorName: { $literal: input.actorName },
      type: { $literal: 'quote' },
      message: {
        $concat: [
          { $literal: 'Teklif #' },
          { $toString: quoteNo },
          { $literal: ` eklendi: ${formatQuoteAmountTr(input.amount)}` },
        ],
      },
    };

    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      [
        {
          $set: {
            quotes: {
              $concatArrays: [{ $ifNull: ['$quotes', []] }, [quote]],
            },
            activity: {
              $concatArrays: [[activityEntry], { $ifNull: ['$activity', []] }],
            },
            updatedAt: now,
          },
        },
      ],
      { returnDocument: 'after' },
    );

    if (!result) {
      throw new NotFoundException('İş emri bulunamadı');
    }

    return result;
  }

  /**
   * Teklif durumunu degistirir. Onaylama tek bir pipeline icinde yapilir:
   * hedef teklif onaylanirken onceki onayli teklif beklemeye alinir ve
   * approvedQuoteId/approvedAmount dizinin son halinden turetilir. Bu yuzden
   * "iki onayli teklif" ya da "dizi ile ozet alan celisiyor" durumu olusamaz.
   */
  async decideQuote(
    organizationId: ObjectId,
    id: ObjectId,
    quoteId: string,
    status: QuoteStatus,
    actorName: string,
  ): Promise<WorkOrderDocument> {
    const current = await this.findById(organizationId, id);
    const quote = (current.quotes ?? []).find((item) => item.id === quoteId);

    if (!quote) {
      throw new NotFoundException('Teklif bulunamadı');
    }

    const now = new Date();
    const decided = {
      $mergeObjects: [
        '$$quote',
        {
          status,
          decidedAt: { $literal: now },
          decidedBy: { $literal: actorName },
        },
      ],
    };

    // Baska bir teklif onaylandiginda eskisi reddedilmis sayilmaz, beklemeye doner.
    const demotedIfApproved =
      status === 'onaylandi'
        ? {
            $cond: [
              { $eq: ['$$quote.status', 'onaylandi'] },
              {
                $mergeObjects: [
                  '$$quote',
                  { status: 'beklemede', decidedAt: null, decidedBy: null },
                ],
              },
              '$$quote',
            ],
          }
        : '$$quote';

    const approved = {
      $filter: {
        input: '$quotes',
        as: 'quote',
        cond: { $eq: ['$$quote.status', 'onaylandi'] },
      },
    };

    const activityEntry = {
      id: { $literal: this.newActivityId() },
      at: { $literal: now },
      actorName: { $literal: actorName },
      type: { $literal: 'quote' },
      message: {
        $literal: `Teklif #${quote.no} ${QUOTE_DECISION_LABELS[status]}: ${formatQuoteAmountTr(quote.amount)}`,
      },
    };

    const result = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null },
      [
        {
          $set: {
            quotes: {
              $map: {
                input: { $ifNull: ['$quotes', []] },
                as: 'quote',
                in: {
                  $cond: [
                    { $eq: ['$$quote.id', { $literal: quoteId }] },
                    decided,
                    demotedIfApproved,
                  ],
                },
              },
            },
          },
        },
        {
          $set: {
            approvedQuoteId: {
              $ifNull: [
                {
                  $first: {
                    $map: { input: approved, as: 'quote', in: '$$quote.id' },
                  },
                },
                null,
              ],
            },
            approvedAmount: {
              $ifNull: [
                {
                  $first: {
                    $map: {
                      input: approved,
                      as: 'quote',
                      in: '$$quote.amount',
                    },
                  },
                },
                null,
              ],
            },
            activity: {
              $concatArrays: [[activityEntry], { $ifNull: ['$activity', []] }],
            },
            updatedAt: now,
          },
        },
      ],
      { returnDocument: 'after' },
    );

    if (!result) {
      throw new NotFoundException('İş emri bulunamadı');
    }

    return result;
  }

  private newQuoteId(): string {
    return `q-${randomBytes(4).toString('hex')}`;
  }

  private newActivityId(): string {
    return `a-${randomBytes(4).toString('hex')}`;
  }
}
