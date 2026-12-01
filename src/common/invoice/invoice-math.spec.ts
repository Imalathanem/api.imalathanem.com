import { computeInvoice, MathLine, validateInvoiceRules } from './invoice-math';

const line = (overrides: Partial<MathLine> = {}): MathLine => ({
  quantity: 1,
  unitPrice: 10000,
  discountRate: 0,
  vatRate: 20,
  withholdingRate: null,
  specialBase: null,
  ...overrides,
});

describe('computeInvoice', () => {
  it('tek kalem: miktar x fiyat, %20 KDV', () => {
    const result = computeInvoice([line({ quantity: 2 })], 0);

    expect(result.lines[0]).toEqual({
      gross: 20000,
      lineDiscount: 0,
      generalDiscountShare: 0,
      net: 20000,
      vatBase: 20000,
      vat: 4000,
      withholding: 0,
    });
    expect(result.totals.payable).toBe(24000);
  });

  it('ondalik miktari kurusa yuvarlar', () => {
    const result = computeInvoice([line({ quantity: 1.5, unitPrice: 333 })], 0);
    expect(result.lines[0].gross).toBe(500);
  });

  it('satir iskontosu', () => {
    const result = computeInvoice([line({ discountRate: 10 })], 0);
    expect(result.lines[0].lineDiscount).toBe(1000);
    expect(result.totals.taxBase).toBe(9000);
    expect(result.totals.vat).toBe(1800);
  });

  it('genel iskontoyu oranla dagitir, artan kurus son satira', () => {
    const result = computeInvoice(
      [line({ unitPrice: 10000 }), line({ unitPrice: 20000 })],
      1000,
    );

    expect(result.lines.map((l) => l.generalDiscountShare)).toEqual([333, 667]);
    expect(result.lines.map((l) => l.net)).toEqual([9667, 19333]);
    expect(result.totals.discount).toBe(1000);
    expect(result.totals.taxBase).toBe(29000);
  });

  it('genel iskonto toplamdan buyukse hata', () => {
    expect(() => computeInvoice([line()], 10001)).toThrow(
      'Genel iskonto fatura tutarını aşamaz',
    );
  });

  it('KDV oran kirilimi orana gore sirali', () => {
    const result = computeInvoice(
      [line({ vatRate: 20 }), line({ vatRate: 1 }), line({ vatRate: 20 })],
      0,
    );

    expect(result.totals.vatByRate).toEqual([
      { rate: 1, base: 10000, vat: 100 },
      { rate: 20, base: 20000, vat: 4000 },
    ]);
    expect(result.totals.vat).toBe(4100);
  });

  it('tevkifat: KDV x pay/10, odenecekten duser', () => {
    const result = computeInvoice([line({ withholdingRate: 5 })], 0);

    expect(result.totals.vat).toBe(2000);
    expect(result.totals.withholding).toBe(1000);
    expect(result.totals.payable).toBe(11000);
  });

  it('ozel matrah: KDV ozel matrahtan hesaplanir', () => {
    const result = computeInvoice([line({ specialBase: 4000 })], 0);

    expect(result.lines[0].vat).toBe(800);
    expect(result.totals.payable).toBe(10800);
  });
});

describe('validateInvoiceRules', () => {
  const base = {
    type: 'SATIS' as const,
    refInvoiceId: null,
    lines: [
      {
        vatRate: 20,
        vatExemptionCode: null,
        withholdingCode: null,
        withholdingRate: null,
        specialBase: null,
        specialBaseCode: null,
      },
    ],
  };

  it('kalemsiz fatura gecersiz', () => {
    expect(validateInvoiceRules({ ...base, lines: [] })).toBe(
      'Faturada en az bir kalem olmalı',
    );
  });

  it('TEVKIFAT turunde en az bir satirda tevkifat zorunlu', () => {
    expect(validateInvoiceRules({ ...base, type: 'TEVKIFAT' })).toBe(
      'Tevkifatlı faturada en az bir kalemde tevkifat kodu olmalı',
    );
  });

  it('tevkifat kodu SATIS turunde kullanilamaz', () => {
    expect(
      validateInvoiceRules({
        ...base,
        lines: [
          { ...base.lines[0], withholdingCode: '603', withholdingRate: 7 },
        ],
      }),
    ).toBe('Tevkifat kodu yalnızca tevkifatlı faturada kullanılır');
  });

  it('ISTISNA turunde %0 KDV satirinda istisna kodu zorunlu', () => {
    expect(
      validateInvoiceRules({
        ...base,
        type: 'ISTISNA',
        lines: [{ ...base.lines[0], vatRate: 0 }],
      }),
    ).toBe('KDV %0 olan kalemlerde istisna kodu seçilmeli');
  });

  it('IADE turunde iade edilen fatura zorunlu', () => {
    expect(validateInvoiceRules({ ...base, type: 'IADE' })).toBe(
      'İade faturasında iade edilen fatura seçilmeli',
    );
  });

  it('OZELMATRAH turunde ozel matrah ve kodu zorunlu', () => {
    expect(validateInvoiceRules({ ...base, type: 'OZELMATRAH' })).toBe(
      'Özel matrahlı faturada her kalemde özel matrah tutarı ve kodu olmalı',
    );
  });

  it('gecerli SATIS', () => {
    expect(validateInvoiceRules(base)).toBeNull();
  });
});
