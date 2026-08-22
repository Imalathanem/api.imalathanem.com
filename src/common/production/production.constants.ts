export const PRODUCTION_STATUSES = [
  'kuyrukta',
  'uretimde',
  'kalite',
  'tamamlandi',
] as const;

export type ProductionStatus = (typeof PRODUCTION_STATUSES)[number];

export const PRODUCTION_UNITS = [
  'adet',
  'kg',
  'metre',
  'metrekare',
  'takim',
] as const;

export type ProductionUnit = (typeof PRODUCTION_UNITS)[number];

export const PRODUCTION_SORTS = ['termin', 'yeni', 'durum'] as const;

export type ProductionSort = (typeof PRODUCTION_SORTS)[number];

export const PRODUCTION_STATUS_LABELS: Record<ProductionStatus, string> = {
  kuyrukta: 'Kuyrukta',
  uretimde: 'Üretimde',
  kalite: 'Kalite',
  tamamlandi: 'Tamamlandı',
};

const STATUS_FLOW: ProductionStatus[] = [
  'kuyrukta',
  'uretimde',
  'kalite',
  'tamamlandi',
];

export function nextProductionStatus(
  status: ProductionStatus,
): ProductionStatus | null {
  const index = STATUS_FLOW.indexOf(status);
  if (index < 0 || index >= STATUS_FLOW.length - 1) {
    return null;
  }
  return STATUS_FLOW[index + 1] ?? null;
}

export function progressForProductionStatus(
  status: ProductionStatus,
  currentProgress: number,
): number {
  const progressByStatus: Record<ProductionStatus, number> = {
    kuyrukta: Math.min(currentProgress, 10),
    uretimde: Math.max(currentProgress, 40),
    kalite: Math.max(currentProgress, 85),
    tamamlandi: 100,
  };
  return progressByStatus[status];
}
