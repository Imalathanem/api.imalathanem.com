import { ClientSession, ObjectId } from 'mongodb';
import {
  Currency,
  TransactionType,
} from '../../common/customer/customer.constants';
import {
  LedgerSource,
  LedgerStatus,
} from '../../common/ledger/ledger.constants';

export interface LedgerEntryDocument {
  _id: ObjectId;
  /** Insan okunur / migrate edilen eski hareket id'si (at-...). */
  id: string;
  organizationId: ObjectId;
  customerId: ObjectId;
  at: Date;
  actorName: string;
  type: TransactionType;
  amount: number;
  /** Eski kayitlarda yok — okurken cari para birimi varsayilir. */
  currency?: Currency;
  message: string;
  source: LedgerSource;
  status: LedgerStatus;
  workOrderId: ObjectId | null;
  quoteId: string | null;
  reversesEntryId: string | null;
  /** Eski kayitlarda yok. */
  invoiceId?: ObjectId | null;
  paymentId?: ObjectId | null;
  createdAt: Date;
}

export interface LedgerEntryResponse {
  id: string;
  at: string;
  actorName: string;
  type: TransactionType;
  amount: number;
  currency: Currency;
  message: string;
  source: LedgerSource;
  status: LedgerStatus;
  workOrderId: string | null;
  quoteId: string | null;
  reversesEntryId: string | null;
  invoiceId: string | null;
  paymentId: string | null;
}

export interface PostLedgerEntryInput {
  organizationId: ObjectId;
  customerId: ObjectId;
  type: TransactionType;
  amount: number;
  currency?: Currency;
  actorName: string;
  note?: string | null;
  message?: string;
  source: LedgerSource;
  workOrderId?: ObjectId | null;
  quoteId?: string | null;
  reversesEntryId?: string | null;
  /** Migrate: mevcut id korunur. */
  id?: string;
  at?: Date;
  /** Migrate: bakiye zaten yansimis; $inc yapma. */
  skipBalance?: boolean;
  invoiceId?: ObjectId | null;
  paymentId?: ObjectId | null;
  /** Verilirse yazmalar bu transaction icinde yapilir. */
  session?: ClientSession;
}

export interface SyncQuoteFaturaInput {
  organizationId: ObjectId;
  customerId: ObjectId | null;
  workOrderId: ObjectId;
  workOrderCode: string;
  approvedQuoteId: string | null;
  approvedAmount: number | null;
  actorName: string;
}

export type SyncQuoteFaturaReason =
  | 'no_customer'
  | 'customer_not_found'
  | 'unchanged'
  | 'synced'
  | 'reversed'
  | 'noop';

export interface SyncQuoteFaturaResult {
  ok: boolean;
  reason: SyncQuoteFaturaReason;
}

export interface ReverseLedgerEntryInput {
  organizationId: ObjectId;
  entryId: string;
  actorName: string;
  source: LedgerSource;
  message: string;
  session?: ClientSession;
}
