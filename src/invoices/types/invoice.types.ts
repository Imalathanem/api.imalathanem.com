import { ObjectId } from 'mongodb';
import { Currency } from '../../common/customer/customer.constants';
import {
  InvoiceDirection,
  InvoiceDocumentKind,
  InvoiceStatus,
  InvoiceType,
  InvoiceUnit,
  PaymentStatus,
  VatRate,
} from '../../common/invoice/invoice.constants';
import { InvoiceTotals, LineAmounts } from '../../common/invoice/invoice-math';
import { PaginationInput } from '../../common/pagination/pagination';
import { WorkOrderQuoteDocument } from '../../work-orders/types/work-order.types';

export interface InvoiceLineDocument {
  id: string;
  productId: ObjectId | null;
  description: string;
  quantity: number;
  unit: InvoiceUnit;
  /** kurus */
  unitPrice: number;
  discountRate: number;
  vatRate: VatRate;
  vatExemptionCode: string | null;
  withholdingCode: string | null;
  withholdingRate: number | null;
  specialBase: number | null;
  specialBaseCode: string | null;
  /** Sunucu hesaplar. */
  amounts: LineAmounts;
}

export interface InvoiceParty {
  name: string;
  taxNumber: string;
  taxOffice: string;
  address: string;
  district: string;
  city: string;
  email: string;
}

export interface InvoiceDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  direction: InvoiceDirection;
  type: InvoiceType;
  documentKind: InvoiceDocumentKind;
  status: InvoiceStatus;
  number: string | null;
  uuid: string | null;
  customerId: ObjectId;
  /** Taslakta carinin o anki bilgisi; kesilince dondurulur. */
  party: InvoiceParty;
  issueDate: Date;
  dueDate: Date | null;
  currency: Currency;
  exchangeRate: number | null;
  lines: InvoiceLineDocument[];
  /** Genel iskonto, kurus. */
  discountTotal: number;
  totals: InvoiceTotals;
  /** Baglanan tahsilat/odeme toplami (kurus); payments ile ayni transaction'da guncellenir. */
  paidAmount: number;
  workOrderId: ObjectId | null;
  /** Teklif onayindan uretilen taslakta onayli teklif id'si. */
  quoteId: string | null;
  refInvoiceId: ObjectId | null;
  note: string | null;
  ledgerEntryId: string | null;
  issuedAt: Date | null;
  cancelledAt: Date | null;
  createdBy: string;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface InvoiceLineInput {
  productId: string | null;
  description: string;
  quantity: number;
  unit: InvoiceUnit;
  unitPrice: number;
  discountRate: number;
  vatRate: VatRate;
  vatExemptionCode: string | null;
  withholdingCode: string | null;
  withholdingRate: number | null;
  specialBase: number | null;
  specialBaseCode: string | null;
}

export interface SaveInvoiceInput {
  organizationId: ObjectId;
  direction: InvoiceDirection;
  type: InvoiceType;
  customerId: ObjectId;
  issueDate: Date;
  dueDate: Date | null;
  currency: Currency;
  exchangeRate: number | null;
  lines: InvoiceLineInput[];
  discountTotal: number;
  workOrderId: ObjectId | null;
  refInvoiceId: ObjectId | null;
  note: string | null;
  actorName: string;
}

export interface InvoiceListFilters extends PaginationInput {
  direction?: InvoiceDirection;
  status?: InvoiceStatus;
  customerId?: ObjectId;
  workOrderId?: ObjectId;
  paymentStatus?: PaymentStatus | 'gecikmis';
  from?: Date;
  to?: Date;
  search?: string;
}

export interface InvoiceLineResponse extends Omit<
  InvoiceLineDocument,
  'productId'
> {
  productId: string | null;
}

export interface InvoiceResponse {
  id: string;
  direction: InvoiceDirection;
  type: InvoiceType;
  documentKind: InvoiceDocumentKind;
  status: InvoiceStatus;
  number: string | null;
  customerId: string;
  party: InvoiceParty;
  issueDate: string;
  dueDate: string | null;
  currency: Currency;
  exchangeRate: number | null;
  lines: InvoiceLineResponse[];
  discountTotal: number;
  totals: InvoiceTotals;
  paidAmount: number;
  remaining: number;
  paymentStatus: PaymentStatus;
  overdue: boolean;
  workOrderId: string | null;
  quoteId: string | null;
  refInvoiceId: string | null;
  note: string | null;
  issuedAt: string | null;
  cancelledAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncQuoteDraftInput {
  organizationId: ObjectId;
  customerId: ObjectId | null;
  workOrderId: ObjectId;
  workOrderCode: string;
  /** Onayli teklif; onay yoksa null (taslak silinir). Tutarlar TL. */
  approvedQuote: WorkOrderQuoteDocument | null;
  actorName: string;
}
