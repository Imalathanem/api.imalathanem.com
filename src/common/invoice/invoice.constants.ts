export const INVOICE_DIRECTIONS = ['satis', 'alis'] as const;
export type InvoiceDirection = (typeof INVOICE_DIRECTIONS)[number];

/** UBL-TR InvoiceTypeCode karsiliklari. */
export const INVOICE_TYPES = [
  'SATIS',
  'IADE',
  'TEVKIFAT',
  'ISTISNA',
  'OZELMATRAH',
] as const;
export type InvoiceType = (typeof INVOICE_TYPES)[number];

export const INVOICE_DOCUMENT_KINDS = ['ic', 'efatura', 'earsiv'] as const;
export type InvoiceDocumentKind = (typeof INVOICE_DOCUMENT_KINDS)[number];

export const INVOICE_STATUSES = [
  'taslak',
  'kesildi',
  'gonderiliyor',
  'gonderildi',
  'kabul',
  'red',
  'hata',
  'iptal',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** Defterde hareketi olan, tahsilat baglanabilen durumlar. */
export const ISSUED_STATUSES: readonly InvoiceStatus[] = [
  'kesildi',
  'gonderiliyor',
  'gonderildi',
  'kabul',
  'hata',
];

/** UBL birim kodlari: adet, kg, metre, metrekare, takim, saat, gun. */
export const INVOICE_UNITS = [
  'C62',
  'KGM',
  'MTR',
  'MTK',
  'SET',
  'HUR',
  'DAY',
] as const;
export type InvoiceUnit = (typeof INVOICE_UNITS)[number];

export const VAT_RATES = [0, 1, 10, 20] as const;
export type VatRate = (typeof VAT_RATES)[number];

export const INVOICE_SERIES_PATTERN = /^[A-Z]{3}$/;
export const DEFAULT_INVOICE_SERIES = 'IMA';

export type PaymentStatus = 'odenmedi' | 'kismi' | 'odendi';
