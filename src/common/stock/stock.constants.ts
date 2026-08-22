export const STOCK_UNITS = [
  'adet',
  'kg',
  'metre',
  'metrekare',
  'takim',
] as const;

export type StockUnit = (typeof STOCK_UNITS)[number];

export const STOCK_TONES = ['yeterli', 'kritik', 'tukendi'] as const;

export type StockTone = (typeof STOCK_TONES)[number];

export const STOCK_MOVEMENT_TYPES = ['giris', 'cikis'] as const;

export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const STOCK_SORTS = ['ad', 'miktar', 'yeni'] as const;

export type StockSort = (typeof STOCK_SORTS)[number];

export const STOCK_UNIT_LABELS: Record<StockUnit, string> = {
  adet: 'adet',
  kg: 'kg',
  metre: 'metre',
  metrekare: 'm²',
  takim: 'takım',
};

export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  giris: 'Giriş',
  cikis: 'Çıkış',
};

/** Ton saklanmaz; her zaman quantity ve minLevel'dan türetilir. */
export function stockTone(quantity: number, minLevel: number): StockTone {
  if (quantity <= 0) {
    return 'tukendi';
  }
  if (quantity <= minLevel) {
    return 'kritik';
  }
  return 'yeterli';
}

export function formatQuantityTr(value: number): string {
  return new Intl.NumberFormat('tr-TR').format(value);
}
