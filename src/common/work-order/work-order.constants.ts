export const WORK_ORDER_STATUSES = [
  'bekliyor',
  'uretimde',
  'sevkiyatta',
  'tamamlandi',
] as const;

export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const WORK_ORDER_UNITS = ['adet', 'kg', 'metre', 'takim'] as const;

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
