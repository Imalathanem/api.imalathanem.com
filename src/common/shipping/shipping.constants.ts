export const SHIPMENT_STATUSES = ['hazirlaniyor', 'yolda', 'teslim'] as const;

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export const SHIPMENT_SORTS = ['termin', 'yeni', 'durum'] as const;

export type ShipmentSort = (typeof SHIPMENT_SORTS)[number];

export const SHIPMENT_STATUS_LABELS: Record<ShipmentStatus, string> = {
  hazirlaniyor: 'Hazırlanıyor',
  yolda: 'Yolda',
  teslim: 'Teslim edildi',
};

const STATUS_FLOW: ShipmentStatus[] = ['hazirlaniyor', 'yolda', 'teslim'];

export function nextShipmentStatus(
  status: ShipmentStatus,
): ShipmentStatus | null {
  const index = STATUS_FLOW.indexOf(status);
  if (index < 0 || index >= STATUS_FLOW.length - 1) {
    return null;
  }
  return STATUS_FLOW[index + 1] ?? null;
}
