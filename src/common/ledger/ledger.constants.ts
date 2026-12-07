export const LEDGER_SOURCES = [
  'manual',
  'quote_approval',
  'quote_reversal',
  'invoice',
  'invoice_reversal',
  'payment',
  'payment_reversal',
] as const;

export type LedgerSource = (typeof LEDGER_SOURCES)[number];

export const LEDGER_STATUSES = ['posted', 'reversed'] as const;

export type LedgerStatus = (typeof LEDGER_STATUSES)[number];
