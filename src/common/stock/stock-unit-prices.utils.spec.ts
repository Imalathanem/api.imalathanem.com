import {
  normalizeStockUnitPrices,
  pickStockUnitPrice,
  resolveStockUnitPrices,
} from './stock-unit-prices.utils';

describe('stock-unit-prices.utils', () => {
  describe('normalizeStockUnitPrices', () => {
    it('requires a price for each selected unit', () => {
      expect(
        normalizeStockUnitPrices(['metre', 'metrekare'], {
          metre: 150,
          metrekare: 450,
        }),
      ).toEqual({ metre: 150, metrekare: 450 });
    });

    it('rejects missing unit price', () => {
      expect(() =>
        normalizeStockUnitPrices(['metre', 'metrekare'], { metre: 100 }),
      ).toThrow('metrekare birimi icin gecerli bir birim fiyat girin');
    });
  });

  describe('resolveStockUnitPrices', () => {
    it('prefers unitPrices when present', () => {
      expect(
        resolveStockUnitPrices({
          unit: 'adet',
          units: ['adet', 'metre'],
          unitPrices: { adet: 10, metre: 20 },
          unitPrice: 99,
        }),
      ).toEqual({ adet: 10, metre: 20 });
    });

    it('falls back to legacy unitPrice on track unit', () => {
      expect(
        resolveStockUnitPrices({
          unit: 'metre',
          units: ['metre', 'metrekare'],
          unitPrice: 200,
        }),
      ).toEqual({ metre: 200 });
    });
  });

  describe('pickStockUnitPrice', () => {
    it('returns price for unit or zero', () => {
      expect(pickStockUnitPrice({ metre: 150 }, 'metre')).toBe(150);
      expect(pickStockUnitPrice({ metre: 150 }, 'adet')).toBe(0);
    });
  });
});
