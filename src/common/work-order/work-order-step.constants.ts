import { ProcessStep } from '../process/process.constants';
import { StockUnit } from '../stock/stock.constants';
import { WorkOrderStatus } from './work-order.constants';

export const WORK_ORDER_STEP_STATUSES = ['bekliyor', 'tamamlandi'] as const;

export type WorkOrderStepStatus = (typeof WORK_ORDER_STEP_STATUSES)[number];

/**
 * Adim kaydedildiginde is emrinin tasinacagi durum. Tek adim ilerleme sarti
 * aranmaz (bkz. WorkOrdersService.saveStep): teslimat adimi olmayan bir
 * organizasyonda imalat -> montaj gecisi de gecerlidir.
 */
export const STEP_TO_STATUS: Record<ProcessStep, WorkOrderStatus> = {
  olcu: 'bekliyor',
  teklif: 'bekliyor',
  imalat: 'uretimde',
  teslimat: 'sevkiyatta',
  montaj: 'sevkiyatta',
};

export interface OlcuLineItem {
  productId: string | null;
  productName: string;
  unit: StockUnit;
  width: number | null;
  length: number | null;
  quantity: number | null;
  /** Olcu adiminda opsiyonel; fiyat teklifte netlesir. */
  unitPrice: number | null;
  lineTotal: number;
}

export interface OlcuStepData {
  measuredAt: Date | null;
  /** Eski kayitlar icin serbest metin; satirlar varken ozet olarak da tutulabilir. */
  dimensions: string | null;
  lines: OlcuLineItem[];
  /** Fiyati girilmis satirlarin toplami; bilgi amacli, teklif olusturmaz. */
  totalAmount: number;
  notes: string | null;
}

/** Teklif adiminin kendi verisi yok: onayli teklif quotes[] icinde durur. */
export type TeklifStepData = Record<string, never>;

/** Adim atamasindaki kisi. Isim denormalize: liste ekranlari join yapmasin. */
export interface StepAssignee {
  id: string;
  name: string;
}

/**
 * Uretim adimi: birden fazla usta. `assigneeId`/`assigneeName` ilk atanan
 * (eski kayitlar ve ust duzey is emri alani icin).
 */
export interface ImalatStepData {
  assignees: StepAssignee[];
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
}

/** Sevkiyat adimi: tek sofor ekipten secilir, atama zorunlu degil. */
export interface TeslimatStepData {
  driverId: string | null;
  driverName: string | null;
  notes: string | null;
}

/** Montaj adimi: birden fazla usta; alanlar uretimle ayni. */
export interface MontajStepData {
  assignees: StepAssignee[];
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
}

export type WorkOrderStepData =
  | OlcuStepData
  | TeklifStepData
  | ImalatStepData
  | TeslimatStepData
  | MontajStepData;

/**
 * data icindeki tarih alanlari: kayitta Date, yanitta ISO string.
 * Donusum tek yerden yapilsin diye adim basina listelenir.
 */
export const STEP_DATE_FIELDS: Record<ProcessStep, string[]> = {
  olcu: ['measuredAt'],
  teklif: [],
  imalat: [],
  teslimat: [],
  montaj: [],
};

export function stepProgress(completed: number, total: number): number {
  if (total <= 0) {
    return 0;
  }

  return Math.round((Math.min(completed, total) / total) * 100);
}
