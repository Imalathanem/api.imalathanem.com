import {
  assertOlcuLineValid,
  normalizeOlcuLine,
  olcuLineMeasure,
  olcuLineTotal,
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
