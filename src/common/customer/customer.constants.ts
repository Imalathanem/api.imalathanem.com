export const CUSTOMER_TYPES = ['musteri', 'tedarikci'] as const;

export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP'] as const;

export type Currency = (typeof CURRENCIES)[number];

export const DEFAULT_CURRENCY: Currency = 'TRY';

export const CURRENCY_LABELS: Record<Currency, string> = {
  TRY: 'Türk lirası (₺)',
  USD: 'ABD doları ($)',
  EUR: 'Euro (€)',
  GBP: 'İngiliz sterlini (£)',
};

export function resolveCurrency(value: string | null | undefined): Currency {
  if (value && (CURRENCIES as readonly string[]).includes(value)) {
    return value as Currency;
  }
  return DEFAULT_CURRENCY;
}

export const CUSTOMER_TONES = ['alacakli', 'borclu', 'dengede'] as const;

export type CustomerTone = (typeof CUSTOMER_TONES)[number];

/** API / form üzerinden girilebilen hareket tipleri. */
export const MANUAL_TRANSACTION_TYPES = [
  'tahsilat',
  'odeme',
  'fatura',
] as const;

export type ManualTransactionType = (typeof MANUAL_TRANSACTION_TYPES)[number];

/** Ledger'daki tüm hareket tipleri (iptal dahil). */
export const TRANSACTION_TYPES = [
  ...MANUAL_TRANSACTION_TYPES,
  'iptal',
  'alis_faturasi',
  'iade_satis',
  'iade_alis',
  'ters_kayit',
] as const;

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
  iptal: 'İptal',
  alis_faturasi: 'Alış faturası',
  iade_satis: 'Satış iadesi',
  iade_alis: 'Alış iadesi',
  ters_kayit: 'İptal',
};

/** Bakiyeyi azaltan (−) tipler. Pozitif bakiye = alacak. */
const DECREASING_TYPES: readonly TransactionType[] = [
  'tahsilat',
  'iptal',
  'alis_faturasi',
  'iade_satis',
];

/** Pozitif bakiye = alacak. fatura/odeme/iade_alis/ters_kayit +, digerleri −. */
export function applyTransactionDelta(
  balance: number,
  type: TransactionType,
  amount: number,
): number {
  return DECREASING_TYPES.includes(type) ? balance - amount : balance + amount;
}

/** Bir hareketi geri alan tip: + hareketi iptal (−), − hareketi ters_kayit (+). */
export function reverseTypeFor(type: TransactionType): 'iptal' | 'ters_kayit' {
  return DECREASING_TYPES.includes(type) ? 'ters_kayit' : 'iptal';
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

export function formatMoney(
  value: number,
  currency: Currency = DEFAULT_CURRENCY,
): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'TRY' ? 0 : 2,
  }).format(value);
}

/** @deprecated formatMoney(value, 'TRY') kullanın */
export function formatMoneyTr(value: number): string {
  return formatMoney(value, 'TRY');
}
