import { InvoiceType } from './invoice.constants';

/** Tum tutarlar kurus cinsinden tam sayi. */
export interface MathLine {
  quantity: number;
  unitPrice: number;
  /** %, 0-100 */
  discountRate: number;
  vatRate: number;
  /** Tevkifat payi (x/10); yoksa null. */
  withholdingRate: number | null;
  /** Ozel matrah (kurus); yoksa null. */
  specialBase: number | null;
}

export interface LineAmounts {
  gross: number;
  lineDiscount: number;
  generalDiscountShare: number;
  net: number;
  vatBase: number;
  vat: number;
  withholding: number;
}

export interface InvoiceTotals {
  lineExtension: number;
  discount: number;
  taxBase: number;
  vatByRate: { rate: number; base: number; vat: number }[];
  vat: number;
  withholding: number;
  payable: number;
}

export interface InvoiceComputation {
  lines: LineAmounts[];
  totals: InvoiceTotals;
}

function roundKurus(value: number): number {
  return Math.round(value);
}

/**
 * Fatura tutarlarini hesaplar. Yuvarlama satir bazinda yapilir; toplamlar
 * yuvarlanmis satirlarin toplamidir (GIB belgesindeki toplamlarla tutarli).
 */
export function computeInvoice(
  lines: MathLine[],
  generalDiscount: number,
): InvoiceComputation {
  const partial = lines.map((line) => {
    const gross = roundKurus(line.quantity * line.unitPrice);
    const lineDiscount = roundKurus((gross * line.discountRate) / 100);
    return { line, gross, lineDiscount, afterLine: gross - lineDiscount };
  });

  const sumAfter = partial.reduce((sum, row) => sum + row.afterLine, 0);
  if (generalDiscount > sumAfter) {
    throw new RangeError('Genel iskonto fatura tutarını aşamaz');
  }

  // Oransal pay asagi yuvarlanir; artan kurus tutari olan son satira.
  const shares = partial.map((row) =>
    sumAfter === 0
      ? 0
      : Math.floor((generalDiscount * row.afterLine) / sumAfter),
  );
  const remainder = generalDiscount - shares.reduce((a, b) => a + b, 0);
  const lastWithAmount = partial
    .map((row) => row.afterLine > 0)
    .lastIndexOf(true);
  if (remainder > 0 && lastWithAmount >= 0) {
    shares[lastWithAmount] += remainder;
  }

  const amounts: LineAmounts[] = partial.map((row, index) => {
    const net = row.afterLine - shares[index];
    const vatBase = row.line.specialBase ?? net;
    const vat = roundKurus((vatBase * row.line.vatRate) / 100);
    const withholding =
      row.line.withholdingRate === null
        ? 0
        : roundKurus((vat * row.line.withholdingRate) / 10);
    return {
      gross: row.gross,
      lineDiscount: row.lineDiscount,
      generalDiscountShare: shares[index],
      net,
      vatBase,
      vat,
      withholding,
    };
  });

  const byRate = new Map<number, { rate: number; base: number; vat: number }>();
  amounts.forEach((amount, index) => {
    const rate = lines[index].vatRate;
    const bucket = byRate.get(rate) ?? { rate, base: 0, vat: 0 };
    bucket.base += amount.vatBase;
    bucket.vat += amount.vat;
    byRate.set(rate, bucket);
  });

  const sum = (pick: (amount: LineAmounts) => number) =>
    amounts.reduce((total, amount) => total + pick(amount), 0);

  const taxBase = sum((a) => a.net);
  const vat = sum((a) => a.vat);
  const withholding = sum((a) => a.withholding);

  return {
    lines: amounts,
    totals: {
      lineExtension: sum((a) => a.gross),
      discount: sum((a) => a.lineDiscount) + generalDiscount,
      taxBase,
      vatByRate: [...byRate.values()].sort((a, b) => a.rate - b.rate),
      vat,
      withholding,
      payable: taxBase + vat - withholding,
    },
  };
}

export interface RuleLine {
  vatRate: number;
  vatExemptionCode: string | null;
  withholdingCode: string | null;
  withholdingRate: number | null;
  specialBase: number | null;
  specialBaseCode: string | null;
}

export interface RuleInput {
  type: InvoiceType;
  refInvoiceId: unknown;
  lines: RuleLine[];
}

/** Ture ozgu kurallar. Gecerliyse null, degilse kullaniciya gosterilecek mesaj. */
export function validateInvoiceRules(input: RuleInput): string | null {
  const { type, lines } = input;

  if (lines.length === 0) {
    return 'Faturada en az bir kalem olmalı';
  }

  const hasWithholding = lines.some((line) => line.withholdingCode !== null);
  if (type === 'TEVKIFAT' && !hasWithholding) {
    return 'Tevkifatlı faturada en az bir kalemde tevkifat kodu olmalı';
  }
  if (type !== 'TEVKIFAT' && hasWithholding) {
    return 'Tevkifat kodu yalnızca tevkifatlı faturada kullanılır';
  }
  if (
    lines.some(
      (line) =>
        (line.withholdingCode === null) !== (line.withholdingRate === null),
    )
  ) {
    return 'Tevkifat kodu ve oranı birlikte girilmeli';
  }

  if (
    type === 'ISTISNA' &&
    lines.some((line) => line.vatRate === 0 && !line.vatExemptionCode)
  ) {
    return 'KDV %0 olan kalemlerde istisna kodu seçilmeli';
  }

  if (type === 'IADE' && !input.refInvoiceId) {
    return 'İade faturasında iade edilen fatura seçilmeli';
  }

  if (
    type === 'OZELMATRAH' &&
    lines.some((line) => line.specialBase === null || !line.specialBaseCode)
  ) {
    return 'Özel matrahlı faturada her kalemde özel matrah tutarı ve kodu olmalı';
  }
  if (
    type !== 'OZELMATRAH' &&
    lines.some((line) => line.specialBase !== null)
  ) {
    return 'Özel matrah yalnızca özel matrahlı faturada kullanılır';
  }

  return null;
}
