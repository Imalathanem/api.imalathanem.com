import { Injectable } from '@nestjs/common';
import { Db, ObjectId } from 'mongodb';
import { resolveCurrency } from '../common/customer/customer.constants';
import {
  PROCESS_STEPS,
  ProcessStep,
} from '../common/process/process.constants';
import { PRODUCTION_STATUSES } from '../common/production/production.constants';
import { SHIPMENT_STATUSES } from '../common/shipping/shipping.constants';
import {
  WORK_ORDER_STATUSES,
  WorkOrderStatus,
} from '../common/work-order/work-order.constants';
import { DatabaseService } from '../database/database.service';
import {
  CountByKey,
  CriticalStockRow,
  CurrencyTotals,
  CustomerBalanceRow,
  MonthlyCount,
  OperationsSummaryResponse,
  ReportSummaryResponse,
  UpcomingWorkOrderRow,
  WeeklyFlow,
} from './types/report.types';

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const DEFAULT_RANGE_MONTHS = 12;
const TOP_ROWS = 5;
const UPCOMING_DAYS = 7;
const UPCOMING_ROWS = 8;
const WEEKLY_WEEKS = 8;

interface StatusBucket {
  _id: string;
  count: number;
}

@Injectable()
export class ReportsService {
  constructor(private readonly databaseService: DatabaseService) {}

  private db(): Db {
    return this.databaseService.getCatalogDb();
  }

  /** from/to verilmezse son 12 ay. to gunun sonuna cekilir. */
  resolveRange(from?: string, to?: string): { from: Date; to: Date } {
    const end = to ? new Date(to) : new Date();
    end.setHours(23, 59, 59, 999);

    const start = from ? new Date(from) : new Date(end);
    if (!from) {
      start.setMonth(start.getMonth() - DEFAULT_RANGE_MONTHS);
    }
    start.setHours(0, 0, 0, 0);

    return { from: start, to: end };
  }

  async getSummary(
    organizationId: ObjectId,
    from: Date,
    to: Date,
  ): Promise<ReportSummaryResponse> {
    const [workOrders, production, shipping, stock, customers] =
      await Promise.all([
        this.workOrderSection(organizationId, from, to),
        this.statusSection(
          'production_jobs',
          organizationId,
          from,
          to,
          PRODUCTION_STATUSES,
        ),
        this.statusSection(
          'shipments',
          organizationId,
          from,
          to,
          SHIPMENT_STATUSES,
        ),
        this.stockSection(organizationId),
        this.customerSection(organizationId),
      ]);

    return {
      range: { from: from.toISOString(), to: to.toISOString() },
      workOrders,
      production,
      shipping,
      stock,
      customers,
    };
  }

  /**
   * Sahadaki ekip icin gunluk durum: mali veri yok, her role acik.
   * Gecikme tarih araligina bagli degil; eski acilmis is de geciktiyse sayilir.
   */
  async getOperations(
    organizationId: ObjectId,
  ): Promise<OperationsSummaryResponse> {
    const now = new Date();
    const collection = this.db().collection('work_orders');
    const open = {
      organizationId,
      deletedAt: null,
      status: { $ne: 'tamamlandi' },
    };

    const [overdueWorkOrders, stock, byStep, upcoming, weekly] =
      await Promise.all([
        collection.countDocuments({ ...open, dueDate: { $lt: now } }),
        this.stockSection(organizationId),
        this.openByStep(organizationId),
        collection
          .find(
            {
              ...open,
              dueDate: {
                $ne: null,
                $lte: new Date(now.getTime() + UPCOMING_DAYS * MS_PER_DAY),
              },
            },
            {
              projection: {
                code: 1,
                title: 1,
                customerName: 1,
                dueDate: 1,
                status: 1,
                progress: 1,
              },
            },
          )
          .sort({ dueDate: 1 })
          .limit(UPCOMING_ROWS)
          .toArray(),
        this.weeklyFlow(organizationId, now),
      ]);

    return {
      overdueWorkOrders,
      criticalStock: stock.criticalCount,
      emptyStock: stock.emptyCount,
      byStep,
      upcoming: upcoming.map<UpcomingWorkOrderRow>((row) => ({
        id: row._id.toHexString(),
        code: row.code as string,
        title: (row.title as string | undefined) ?? '',
        customerName: row.customerName as string,
        dueDate: (row.dueDate as Date).toISOString(),
        status: row.status as WorkOrderStatus,
        progress: (row.progress as number | undefined) ?? 0,
      })),
      weekly,
      critical: stock.critical,
    };
  }

  /** Adimi olmayan eski kayitlar sayilmaz; sihirbaz yok, adim da yok. */
  private async openByStep(
    organizationId: ObjectId,
  ): Promise<CountByKey<ProcessStep>[]> {
    const buckets = await this.db()
      .collection('work_orders')
      .aggregate<StatusBucket>([
        {
          $match: {
            organizationId,
            deletedAt: null,
            status: { $ne: 'tamamlandi' },
          },
        },
        {
          $project: {
            current: {
              $first: {
                $filter: {
                  input: { $ifNull: ['$steps', []] },
                  as: 'step',
                  cond: { $ne: ['$$step.status', 'tamamlandi'] },
                },
              },
            },
          },
        },
        { $match: { 'current.key': { $type: 'string' } } },
        { $group: { _id: '$current.key', count: { $sum: 1 } } },
      ])
      .toArray();

    return this.toCounts(buckets, PROCESS_STEPS);
  }

  /**
   * Haftalar pazartesi baslar. Ayri bir tamamlanma tarihi tutulmadigi icin
   * tamamlanan isin haftasi updatedAt'ten alinir (avgCompletionDays ile ayni
   * yaklasim).
   */
  private async weeklyFlow(
    organizationId: ObjectId,
    now: Date,
  ): Promise<WeeklyFlow[]> {
    const firstWeek = startOfWeek(now);
    firstWeek.setDate(firstWeek.getDate() - (WEEKLY_WEEKS - 1) * 7);

    const rows = await this.db()
      .collection('work_orders')
      .find(
        {
          organizationId,
          deletedAt: null,
          $or: [
            { createdAt: { $gte: firstWeek } },
            { status: 'tamamlandi', updatedAt: { $gte: firstWeek } },
          ],
        },
        { projection: { status: 1, createdAt: 1, updatedAt: 1 } },
      )
      .toArray();

    const weeks: WeeklyFlow[] = [];
    for (let index = 0; index < WEEKLY_WEEKS; index++) {
      const start = new Date(firstWeek);
      start.setDate(start.getDate() + index * 7);
      weeks.push({ weekStart: toDateKey(start), created: 0, completed: 0 });
    }
    const weekOf = (date: Date | undefined) =>
      date && date >= firstWeek
        ? weeks.find((week) => week.weekStart === toDateKey(startOfWeek(date)))
        : undefined;

    for (const row of rows) {
      const created = weekOf(row.createdAt as Date | undefined);
      if (created) created.created++;
      if (row.status === 'tamamlandi') {
        const completed = weekOf(row.updatedAt as Date | undefined);
        if (completed) completed.completed++;
      }
    }

    return weeks;
  }

  private rangeMatch(organizationId: ObjectId, from: Date, to: Date) {
    return {
      organizationId,
      deletedAt: null,
      createdAt: { $gte: from, $lte: to },
    };
  }

  private toCounts<T extends string>(
    buckets: StatusBucket[],
    all: readonly T[],
  ): CountByKey<T>[] {
    // Hic kaydi olmayan durumlar da 0 ile donsun: grafik ekseni sabit kalir.
    return all.map((key) => ({
      key,
      count: buckets.find((bucket) => bucket._id === key)?.count ?? 0,
    }));
  }

  private async workOrderSection(
    organizationId: ObjectId,
    from: Date,
    to: Date,
  ): Promise<ReportSummaryResponse['workOrders']> {
    const match = this.rangeMatch(organizationId, from, to);
    const collection = this.db().collection('work_orders');

    const [byStatus, byMonth, completion, total, overdue] = await Promise.all([
      collection
        .aggregate<StatusBucket>([
          { $match: match },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ])
        .toArray(),
      collection
        .aggregate<{ _id: string; count: number }>([
          { $match: match },
          {
            $group: {
              _id: {
                $dateToString: { format: '%Y-%m', date: '$createdAt' },
              },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      collection
        .aggregate<{ _id: null; avgMs: number }>([
          { $match: { ...match, status: 'tamamlandi' } },
          {
            $group: {
              _id: null,
              avgMs: { $avg: { $subtract: ['$updatedAt', '$createdAt'] } },
            },
          },
        ])
        .toArray(),
      collection.countDocuments(match),
      collection.countDocuments({
        ...match,
        status: { $ne: 'tamamlandi' },
        dueDate: { $lt: new Date() },
      }),
    ]);

    const avgMs = completion[0]?.avgMs;

    return {
      total,
      byStatus: this.toCounts(byStatus, WORK_ORDER_STATUSES),
      byMonth: byMonth.map<MonthlyCount>((row) => ({
        month: row._id,
        count: row.count,
      })),
      avgCompletionDays:
        typeof avgMs === 'number'
          ? Math.round((avgMs / MS_PER_DAY) * 10) / 10
          : null,
      overdue,
    };
  }

  private async statusSection<T extends string>(
    collectionName: string,
    organizationId: ObjectId,
    from: Date,
    to: Date,
    statuses: readonly T[],
  ): Promise<{ total: number; byStatus: CountByKey<T>[] }> {
    const match = this.rangeMatch(organizationId, from, to);
    const collection = this.db().collection(collectionName);

    const [buckets, total] = await Promise.all([
      collection
        .aggregate<StatusBucket>([
          { $match: match },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ])
        .toArray(),
      collection.countDocuments(match),
    ]);

    return { total, byStatus: this.toCounts(buckets, statuses) };
  }

  /** Stok anlik durumdur; tarih araligindan bagimsiz raporlanir. */
  private async stockSection(
    organizationId: ObjectId,
  ): Promise<ReportSummaryResponse['stock']> {
    const rows = await this.db()
      .collection('stock_items')
      .find(
        { organizationId, deletedAt: null },
        {
          projection: {
            code: 1,
            name: 1,
            quantity: 1,
            minLevel: 1,
            unit: 1,
          },
        },
      )
      .toArray();

    const critical = rows
      .filter((row) => (row.quantity as number) <= (row.minLevel as number))
      .sort((a, b) => (a.quantity as number) - (b.quantity as number));

    return {
      total: rows.length,
      criticalCount: critical.filter((row) => (row.quantity as number) > 0)
        .length,
      emptyCount: rows.filter((row) => (row.quantity as number) <= 0).length,
      critical: critical.slice(0, TOP_ROWS).map<CriticalStockRow>((row) => ({
        id: row._id.toHexString(),
        code: row.code as string,
        name: row.name as string,
        quantity: row.quantity as number,
        minLevel: row.minLevel as number,
        unit: row.unit as string,
      })),
    };
  }

  /** Bakiye de anlik durumdur; tarih araligi uygulanmaz. */
  private async customerSection(
    organizationId: ObjectId,
  ): Promise<ReportSummaryResponse['customers']> {
    const rows = await this.db()
      .collection('customers')
      .find(
        { organizationId, deletedAt: null },
        { projection: { code: 1, name: 1, balance: 1, currency: 1 } },
      )
      .toArray();

    const receivableByCurrency: CurrencyTotals = {};
    const payableByCurrency: CurrencyTotals = {};

    for (const row of rows) {
      const balance = row.balance as number;
      const currency = resolveCurrency(row.currency as string | undefined);
      if (balance > 0) {
        receivableByCurrency[currency] =
          (receivableByCurrency[currency] ?? 0) + balance;
      } else if (balance < 0) {
        payableByCurrency[currency] =
          (payableByCurrency[currency] ?? 0) + Math.abs(balance);
      }
    }

    return {
      receivableByCurrency,
      payableByCurrency,
      topDebtors: rows
        .filter((row) => (row.balance as number) > 0)
        .sort((a, b) => (b.balance as number) - (a.balance as number))
        .slice(0, TOP_ROWS)
        .map<CustomerBalanceRow>((row) => ({
          id: row._id.toHexString(),
          code: row.code as string,
          name: row.name as string,
          balance: row.balance as number,
          currency: resolveCurrency(row.currency as string | undefined),
        })),
    };
  }
}

function startOfWeek(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  // getDay: pazar 0. Pazartesiye geri sar.
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
