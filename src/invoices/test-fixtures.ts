import { InvoiceLineInput } from './types/invoice.types';

export const testLine = (
  overrides: Partial<InvoiceLineInput> = {},
): InvoiceLineInput => ({
  productId: null,
  description: 'Ferforje korkuluk',
  quantity: 2,
  unit: 'MTR',
  unitPrice: 150000,
  discountRate: 0,
  vatRate: 20,
  vatExemptionCode: null,
  withholdingCode: null,
  withholdingRate: null,
  specialBase: null,
  specialBaseCode: null,
  ...overrides,
});
