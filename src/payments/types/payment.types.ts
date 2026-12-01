import { ObjectId } from 'mongodb';
import { Currency } from '../../common/customer/customer.constants';
import { PaginationInput } from '../../common/pagination/pagination';

export const PAYMENT_DIRECTIONS = ['tahsilat', 'odeme'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

export const PAYMENT_METHODS = ['nakit', 'havale', 'kart', 'diger'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface PaymentAllocationDocument {
  invoiceId: ObjectId;
  amount: number;
}

export interface PaymentDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  direction: PaymentDirection;
  customerId: ObjectId;
  /** Listede cari adi icin; olusturma anindaki ad. */
  customerName: string;
  accountId: ObjectId;
  method: PaymentMethod;
  /** kurus */
  amount: number;
  currency: Currency;
  date: Date;
  allocations: PaymentAllocationDocument[];
  note: string | null;
  status: 'posted' | 'reversed';
  ledgerEntryId: string;
  cashMovementId: ObjectId;
  actorName: string;
  reversedAt: Date | null;
  createdAt: Date;
}

export interface AllocationInput {
  invoiceId: ObjectId;
  amount: number;
}

export interface CreatePaymentInput {
  organizationId: ObjectId;
  direction: PaymentDirection;
  customerId: ObjectId;
  accountId: ObjectId;
  method: PaymentMethod;
  amount: number;
  date: Date;
  /** null: otomatik dagit; []: hic dagitma (avans) */
  allocations: AllocationInput[] | null;
  note: string | null;
  actorName: string;
}

export interface PaymentListFilters extends PaginationInput {
  customerId?: ObjectId;
  accountId?: ObjectId;
  direction?: PaymentDirection;
  from?: Date;
  to?: Date;
}

export interface PaymentResponse {
  id: string;
  direction: PaymentDirection;
  customerId: string;
  customerName: string;
  accountId: string;
  method: PaymentMethod;
  amount: number;
  unallocated: number;
  currency: Currency;
  date: string;
  allocations: { invoiceId: string; amount: number }[];
  note: string | null;
  status: 'posted' | 'reversed';
  actorName: string;
  createdAt: string;
}

export interface OpenInvoiceResponse {
  id: string;
  number: string | null;
  issueDate: string;
  dueDate: string | null;
  payable: number;
  remaining: number;
  overdue: boolean;
}
