import {
  assertOlcuLineValid,
  normalizeOlcuLine,
  olcuLineMeasure,
  sumOlcuLines,
} from './olcu-line.utils';

describe('olcuLine utils', () => {
  it('metrekare icin en x boy hesaplar', () => {
    expect(
      olcuLineMeasure({
        unit: 'metrekare',
        width: 2,
        length: 3,
        quantity: null,
      }),
    ).toBe(6);
  });

  it('metre icin uzunluk kullanir', () => {
    expect(
      olcuLineMeasure({
        unit: 'metre',
        width: null,
        length: 4.5,
        quantity: null,
      }),
    ).toBe(4.5);
  });

  it('adet icin miktari kullanir', () => {
    expect(
      olcuLineMeasure({
        unit: 'adet',
        width: null,
        length: null,
        quantity: 12,
      }),
    ).toBe(12);
  });

  it('birim fiyat ile satir toplami hesaplar', () => {
    const line = normalizeOlcuLine({
      productName: 'MDF',
      unit: 'metrekare',
      width: 2,
      length: 2,
      unitPrice: 1500,
    });

    expect(line.lineTotal).toBe(6000);
    expect(sumOlcuLines([line])).toBe(6000);
  });

  it('metrekare satirinda en/boy zorunlu', () => {
    expect(() =>
      assertOlcuLineValid(
        {
          productName: 'MDF',
          unit: 'metrekare',
          width: 0,
          length: 2,
          unitPrice: 100,
        },
        0,
      ),
    ).toThrow('en ve boy');
  });
});

describe('normalizeOlcuLine — kalem iskontosu', () => {
  it('yüzde iskontoyu satır tutarından düşer', () => {
    const line = normalizeOlcuLine({
      productName: 'MDF',
      unit: 'adet',
      quantity: 2,
      unitPrice: 500,
      discountType: 'yuzde',
      discountValue: 10,
    });
    expect(line.lineTotal).toBe(900);
    expect(line.discountAmount).toBe(100);
  });

  it('tutar iskontosu satır tutarını aşamaz', () => {
    expect(() =>
      normalizeOlcuLine({
        productName: 'MDF',
        unit: 'adet',
        quantity: 1,
        unitPrice: 100,
        discountType: 'tutar',
        discountValue: 150,
      }),
    ).toThrow();
  });
});
