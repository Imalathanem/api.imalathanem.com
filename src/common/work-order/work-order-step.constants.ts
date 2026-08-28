import { ProcessStep } from '../process/process.constants';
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

export interface OlcuStepData {
  measuredAt: Date | null;
  dimensions: string;
  notes: string | null;
}

/** Teklif adiminin kendi verisi yok: onayli teklif quotes[] icinde durur. */
export type TeklifStepData = Record<string, never>;

/** Uretim adimi: isi yapacak usta ekipten secilir, uretim notu serbest metin. */
export interface ImalatStepData {
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
}

/** Sevkiyat adimi: sofor ekipten secilir, sevkiyat notu serbest metin. */
export interface TeslimatStepData {
  driverId: string | null;
  driverName: string | null;
  notes: string | null;
}

/** Montaj adimi: usta ekipten secilir, montaj notu serbest metin. */
export interface MontajStepData {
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
