import { BadRequestException } from '@nestjs/common';

/** Teklifte secilebilen KDV oranlari. 0 = KDV eklenmez. */
export const QUOTE_VAT_RATES = [0, 1, 10, 20] as const;

export type QuoteVatRate = (typeof QUOTE_VAT_RATES)[number];

export interface QuoteTotalsInput {
  /** Kalem toplami ya da kalemsiz teklifte girilen tutar (KDV haric). */
  subtotal: number;
  discount: number;
  vatRate: QuoteVatRate;
}

export interface QuoteTotals {
  subtotal: number;
  discount: number;
  vatRate: QuoteVatRate;
  vatAmount: number;
  /** Musterinin odeyecegi tutar: ara toplam - iskonto + KDV. */
  amount: number;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** KDV, iskonto dusuldukten sonraki tutar uzerinden hesaplanir. */
export function computeQuoteTotals(input: QuoteTotalsInput): QuoteTotals {
  const subtotal = roundMoney(input.subtotal);
  const discount = roundMoney(input.discount);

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

  return { subtotal, discount, vatRate: input.vatRate, vatAmount, amount };
}
