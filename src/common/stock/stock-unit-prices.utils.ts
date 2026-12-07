import { BadRequestException } from '@nestjs/common';
import { STOCK_UNITS, StockUnit } from './stock.constants';

/** Secilebilir birim basina satis fiyati (TRY). */
export type StockUnitPrices = Partial<Record<StockUnit, number>>;

export function normalizeStockUnitPrices(
  units: StockUnit[],
  prices: StockUnitPrices | undefined,
): StockUnitPrices {
  const normalized: StockUnitPrices = {};

  for (const unit of units) {
    const price = prices?.[unit];
    if (typeof price !== 'number' || Number.isNaN(price) || price < 0) {
      throw new BadRequestException(
        `${unit} birimi icin gecerli bir birim fiyat girin`,
      );
    }
    normalized[unit] = price;
  }

  for (const key of Object.keys(prices ?? {})) {
    if (!STOCK_UNITS.includes(key as StockUnit)) {
      throw new BadRequestException('Gecersiz birim fiyat anahtari');
    }
  }

  return normalized;
}

/** Eski tek alanli kayitlari okurken birim fiyatlarini turetir. */
export function resolveStockUnitPrices(input: {
  unit: StockUnit;
  units?: StockUnit[];
  unitPrices?: StockUnitPrices;
  unitPrice?: number;
}): StockUnitPrices {
  if (input.unitPrices && Object.keys(input.unitPrices).length > 0) {
    return input.unitPrices;
  }

  const units = input.units?.length ? input.units : [input.unit];
  if (typeof input.unitPrice === 'number' && input.unitPrice >= 0) {
    return { [input.unit]: input.unitPrice };
  }

  return Object.fromEntries(units.map((item) => [item, 0])) as StockUnitPrices;
}

export function pickStockUnitPrice(
  prices: StockUnitPrices,
  unit: StockUnit,
): number {
  return prices[unit] ?? 0;
}
