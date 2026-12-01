import { normalizeOlcuLine, normalizeQuoteLines } from './olcu-line.utils';
import { computeQuoteTotals } from './quote.utils';

describe('teklif hesaplari', () => {
  it('iskontoyu dusup KDV ekler', () => {
    expect(
      computeQuoteTotals({ subtotal: 10_000, discount: 500, vatRate: 20 }),
    ).toEqual({
      subtotal: 10_000,
      discount: 500,
      vatRate: 20,
      vatAmount: 1900,
      amount: 11_400,
    });
  });

  it('KDV 0 iken tutar net tutardir', () => {
    expect(
      computeQuoteTotals({ subtotal: 1234.5, discount: 0, vatRate: 0 }).amount,
    ).toBe(1234.5);
  });

  it('iskonto ara toplami asamaz', () => {
    expect(() =>
      computeQuoteTotals({ subtotal: 100, discount: 150, vatRate: 20 }),
    ).toThrow('İskonto ara toplamdan büyük olamaz');
  });

  it('sifir tutarli teklifi reddeder', () => {
    expect(() =>
      computeQuoteTotals({ subtotal: 100, discount: 100, vatRate: 20 }),
    ).toThrow('Teklif tutarı');
  });

  it('olcu satiri fiyatsiz kaydedilebilir', () => {
    const line = normalizeOlcuLine({
      productName: 'MDF',
      unit: 'metrekare',
      width: 2,
      length: 1.5,
    });

    expect(line.unitPrice).toBeNull();
    expect(line.lineTotal).toBe(0);
  });

  it('teklif kaleminde birim fiyat zorunlu', () => {
    expect(() =>
      normalizeQuoteLines([
        { productName: 'MDF', unit: 'adet', quantity: 2, unitPrice: null },
      ]),
    ).toThrow('Satır 1: birim fiyat girin');
  });
});

describe('computeQuoteTotals — yüzde / tutar iskonto', () => {
  it('yüzde iskontoyu ara toplam üzerinden hesaplar', () => {
    const totals = computeQuoteTotals({
      subtotal: 1000,
      discount: 0,
      discountType: 'yuzde',
      discountValue: 10,
      vatRate: 20,
    });
    expect(totals.discount).toBe(100);
    expect(totals.amount).toBe(1080);
  });

  it('yüzde 100’ü aşarsa reddeder', () => {
    expect(() =>
      computeQuoteTotals({
        subtotal: 1000,
        discount: 0,
        discountType: 'yuzde',
        discountValue: 101,
        vatRate: 0,
      }),
    ).toThrow();
  });
});
