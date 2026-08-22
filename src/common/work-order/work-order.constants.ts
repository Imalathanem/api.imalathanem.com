export const WORK_ORDER_STATUSES = [
  'bekliyor',
  'uretimde',
  'sevkiyatta',
  'tamamlandi',
] as const;

export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const WORK_ORDER_UNITS = [
  'adet',
  'kg',
  'metre',
  'metrekare',
  'takim',
] as const;

export type WorkOrderUnit = (typeof WORK_ORDER_UNITS)[number];

export const WORK_ORDER_SORTS = ['yeni', 'termin', 'durum'] as const;

export type WorkOrderSort = (typeof WORK_ORDER_SORTS)[number];

export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  bekliyor: 'Bekliyor',
  uretimde: 'Üretimde',
  sevkiyatta: 'Sevkiyatta',
  tamamlandi: 'Tamamlandı',
};

const STATUS_FLOW: WorkOrderStatus[] = [
  'bekliyor',
  'uretimde',
  'sevkiyatta',
  'tamamlandi',
];

export function nextWorkOrderStatus(
  status: WorkOrderStatus,
): WorkOrderStatus | null {
  const index = STATUS_FLOW.indexOf(status);
  if (index < 0 || index >= STATUS_FLOW.length - 1) {
    return null;
  }
  return STATUS_FLOW[index + 1] ?? null;
}

export function progressForStatus(
  status: WorkOrderStatus,
  currentProgress: number,
): number {
  const progressByStatus: Record<WorkOrderStatus, number> = {
    bekliyor: Math.min(currentProgress, 10),
    uretimde: Math.max(currentProgress, 40),
    sevkiyatta: Math.max(currentProgress, 85),
    tamamlandi: 100,
  };
  return progressByStatus[status];
}

/**
 * Teklif akisi: bir is emrine birden fazla teklif girilir, biri onaylanir.
 * Gonderim/taslak gibi ara durum yok — onaylanan teklif isin fiyatidir.
 */
export const QUOTE_STATUSES = ['beklemede', 'onaylandi', 'reddedildi'] as const;

export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  beklemede: 'Beklemede',
  onaylandi: 'Onaylandı',
  reddedildi: 'Reddedildi',
};

/**
 * Teklif tutari kurus dahil yazilir. Cari bakiyesindeki gibi yuvarlamak
 * teklifte yaniltici olur: 18.750,50 TL'yi 18.751 TL gostermek fiyati degistirir.
 */
export function formatQuoteAmountTr(value: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export const QUOTE_DECISION_LABELS: Record<QuoteStatus, string> = {
  beklemede: 'beklemeye alındı',
  onaylandi: 'onaylandı',
  reddedildi: 'reddedildi',
};
