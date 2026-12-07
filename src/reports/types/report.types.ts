import { Currency } from '../../common/customer/customer.constants';
import { ProcessStep } from '../../common/process/process.constants';
import { ProductionStatus } from '../../common/production/production.constants';
import { ShipmentStatus } from '../../common/shipping/shipping.constants';
import { WorkOrderStatus } from '../../common/work-order/work-order.constants';

export interface CountByKey<T extends string> {
  key: T;
  count: number;
}

export interface MonthlyCount {
  /** YYYY-MM */
  month: string;
  count: number;
}

export interface CriticalStockRow {
  id: string;
  code: string;
  name: string;
  quantity: number;
  minLevel: number;
  unit: string;
}

export interface CustomerBalanceRow {
  id: string;
  code: string;
  name: string;
  balance: number;
  currency: Currency;
}

export type CurrencyTotals = Partial<Record<Currency, number>>;

export interface ReportSummaryResponse {
  range: { from: string; to: string };
  workOrders: {
    total: number;
    byStatus: CountByKey<WorkOrderStatus>[];
    byMonth: MonthlyCount[];
    /** Olusturma-tamamlanma arasi ortalama gun; hic tamamlanan yoksa null. */
    avgCompletionDays: number | null;
    overdue: number;
  };
  production: {
    total: number;
    byStatus: CountByKey<ProductionStatus>[];
  };
  shipping: {
    total: number;
    byStatus: CountByKey<ShipmentStatus>[];
  };
  stock: {
    total: number;
    criticalCount: number;
    emptyCount: number;
    critical: CriticalStockRow[];
  };
  customers: {
    receivableByCurrency: CurrencyTotals;
    payableByCurrency: CurrencyTotals;
    topDebtors: CustomerBalanceRow[];
  };
}

/** Sahadaki ekip icin; mali veri icermez. */
export interface OperationsSummaryResponse {
  overdueWorkOrders: number;
  criticalStock: number;
  emptyStock: number;
  /** Acik islerin su an bekledigi adim: ilk tamamlanmamis adim. */
  byStep: CountByKey<ProcessStep>[];
  /** Termini gecmis ya da onumuzdeki gunlerde dolacak acik isler. */
  upcoming: UpcomingWorkOrderRow[];
  /** Son haftalarda acilan ve tamamlanan is sayisi, eskiden yeniye. */
  weekly: WeeklyFlow[];
  critical: CriticalStockRow[];
}

export interface UpcomingWorkOrderRow {
  id: string;
  code: string;
  title: string;
  customerName: string;
  dueDate: string;
  status: WorkOrderStatus;
  progress: number;
}

export interface WeeklyFlow {
  /** Haftanin pazartesisi, YYYY-MM-DD */
  weekStart: string;
  created: number;
  completed: number;
}
