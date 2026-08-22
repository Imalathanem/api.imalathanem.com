export const CUSTOMER_TYPES = ['musteri', 'tedarikci'] as const;

export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const CUSTOMER_TONES = ['alacakli', 'borclu', 'dengede'] as const;

export type CustomerTone = (typeof CUSTOMER_TONES)[number];

export const TRANSACTION_TYPES = ['tahsilat', 'odeme', 'fatura'] as const;

export type TransactionType = (typeof TRANSACTION_TYPES)[number];

/**
 * VKN 10, TC kimlik 11 hane. Alan zorunlu olmadigi icin bos deger de gecerli.
 * Checksum dogrulamasi bilerek yapilmiyor: gecerli ama alisilmadik numaralari
 * reddetmek kayit girisini engeller.
 */
export const TAX_NUMBER_PATTERN = /^(|\d{10}|\d{11})$/;

export const CUSTOMER_SORTS = ['ad', 'bakiye', 'yeni'] as const;

export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  musteri: 'Müşteri',
  tedarikci: 'Tedarikçi',
};

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  tahsilat: 'Tahsilat',
  odeme: 'Ödeme',
  fatura: 'Fatura',
};

/** Pozitif bakiye = alacak. fatura +, tahsilat −, ödeme + (borç kapatma). */
export function applyTransactionDelta(
  balance: number,
  type: TransactionType,
  amount: number,
): number {
  if (type === 'tahsilat') {
    return balance - amount;
  }
  return balance + amount;
}

/** Bakiye işaretine göre ton. Saklanmaz, her zaman türetilir. */
export function customerTone(balance: number): CustomerTone {
  if (balance > 0) {
    return 'alacakli';
  }
  if (balance < 0) {
    return 'borclu';
  }
  return 'dengede';
}

export function formatMoneyTr(value: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: 0,
  }).format(value);
}
