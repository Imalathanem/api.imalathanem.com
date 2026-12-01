import { ClientSession, ObjectId } from 'mongodb';
import { Currency } from '../../common/customer/customer.constants';
import { PaginationInput } from '../../common/pagination/pagination';

export const CASH_ACCOUNT_KINDS = ['kasa', 'banka', 'pos'] as const;
export type CashAccountKind = (typeof CASH_ACCOUNT_KINDS)[number];

export type CashMovementType =
  | 'acilis'
  | 'tahsilat'
  | 'odeme'
  | 'virman_giris'
  | 'virman_cikis'
  | 'duzeltme';

export interface CashAccountDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  kind: CashAccountKind;
  name: string;
  currency: Currency;
  iban: string | null;
  /** Hareket toplaminin onbellegi (kurus); hareketle ayni transaction'da $inc. */
  balance: number;
  archivedAt: Date | null;
  /** Otomatik acilan kasa. */
  isDefault?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CashMovementDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  accountId: ObjectId;
  at: Date;
  type: CashMovementType;
  /** kurus, isaretli: + giris, − cikis */
  amount: number;
  paymentId: ObjectId | null;
  transferId: string | null;
  note: string | null;
  status: 'posted' | 'reversed';
  reversesMovementId: ObjectId | null;
  actorName: string;
  createdAt: Date;
}

export interface CreateCashAccountInput {
  organizationId: ObjectId;
  kind: CashAccountKind;
  name: string;
  currency: Currency;
  iban: string | null;
  openingBalance: number;
  actorName: string;
}

export interface PostMovementInput {
  organizationId: ObjectId;
  accountId: ObjectId;
  at: Date;
  type: CashMovementType;
  amount: number;
  paymentId?: ObjectId | null;
  transferId?: string | null;
  note?: string | null;
  actorName: string;
  session?: ClientSession;
}

export interface TransferInput {
  organizationId: ObjectId;
  fromAccountId: ObjectId;
  toAccountId: ObjectId;
  amount: number;
  at: Date;
  note: string | null;
  actorName: string;
}

export interface MovementFilters extends PaginationInput {
  from?: Date;
  to?: Date;
}

export interface CashAccountResponse {
  id: string;
  kind: CashAccountKind;
  name: string;
  currency: Currency;
  iban: string | null;
  balance: number;
  archived: boolean;
  createdAt: string;
}

export interface CashMovementResponse {
  id: string;
  accountId: string;
  at: string;
  type: CashMovementType;
  amount: number;
  paymentId: string | null;
  transferId: string | null;
  note: string | null;
  status: 'posted' | 'reversed';
  actorName: string;
}
