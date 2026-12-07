import { BadRequestException } from '@nestjs/common';

/** Teklifte secilebilen KDV oranlari. 0 = KDV eklenmez. */
export const QUOTE_VAT_RATES = [0, 1, 10, 20] as const;

export type QuoteVatRate = (typeof QUOTE_VAT_RATES)[number];

/** Iskonto ya sabit tutardir (TL) ya da bir bedelin yuzdesi. */
export const DISCOUNT_TYPES = ['tutar', 'yuzde'] as const;

export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export interface QuoteTotalsInput {
  /** Kalem toplami ya da kalemsiz teklifte girilen tutar (KDV haric). */
  subtotal: number;
  /** TL iskonto. `discountValue` verilirse yok sayilir. */
  discount: number;
  /** Girilen iskonto: tutar (TL) ya da yuzde; genel toplam uzerinden uygulanir. */
  discountType?: DiscountType | null;
  discountValue?: number | null;
  vatRate: QuoteVatRate;
}

export interface QuoteTotals {
  subtotal: number;
  discount: number;
  discountType?: DiscountType;
  discountValue?: number;
  vatRate: QuoteVatRate;
  vatAmount: number;
  /** Musterinin odeyecegi tutar: ara toplam - iskonto + KDV. */
  amount: number;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Iskonto girdisini `base` uzerinden TL'ye cevirir. Yuzde 100'u, tutar
 * bedeli asamaz.
 */
export function resolveDiscountAmount(
  base: number,
  type: DiscountType | null | undefined,
  value: number | null | undefined,
): number {
  const raw = value ?? 0;

  if (raw < 0) {
    throw new BadRequestException('İskonto negatif olamaz');
  }

  if (type === 'yuzde') {
    if (raw > 100) {
      throw new BadRequestException('İskonto yüzdesi 100’ü aşamaz');
    }
    return roundMoney((base * raw) / 100);
  }

  if (roundMoney(raw) > base) {
    throw new BadRequestException('İskonto tutarı bedelden büyük olamaz');
  }
  return roundMoney(raw);
}

/** KDV, iskonto dusuldukten sonraki tutar uzerinden hesaplanir. */
export function computeQuoteTotals(input: QuoteTotalsInput): QuoteTotals {
  const subtotal = roundMoney(input.subtotal);
  const hasValue =
    input.discountValue !== null && input.discountValue !== undefined;
  const discount = hasValue
    ? resolveDiscountAmount(subtotal, input.discountType, input.discountValue)
    : roundMoney(input.discount);

  if (discount < 0) {
    throw new BadRequestException('İskonto negatif olamaz');
  }

  if (discount > subtotal) {
    throw new BadRequestException('İskonto ara toplamdan büyük olamaz');
  }

  const net = roundMoney(subtotal - discount);
  const vatAmount = roundMoney((net * input.vatRate) / 100);
  const amount = roundMoney(net + vatAmount);

  if (amount < 0.01) {
    throw new BadRequestException('Teklif tutarı 0’dan büyük olmalı');
  }

  return {
    subtotal,
    discount,
    ...(hasValue
      ? {
          discountType: input.discountType ?? 'tutar',
          discountValue: input.discountValue as number,
        }
      : {}),
    vatRate: input.vatRate,
    vatAmount,
    amount,
  };
}
