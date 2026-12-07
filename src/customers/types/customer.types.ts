import { ObjectId } from 'mongodb';
import { PaginationInput } from '../../common/pagination/pagination';
import {
  Currency,
  CustomerSort,
  CustomerTone,
  CustomerType,
  ManualTransactionType,
  TransactionType,
} from '../../common/customer/customer.constants';

export interface CustomerTransactionDocument {
  id: string;
  at: Date;
  actorName: string;
  type: TransactionType;
  amount: number;
  message: string;
}

export interface CustomerDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  code: string;
  name: string;
  type: CustomerType;
  phone: string;
  city: string;
  /** Acik adres. Eski kayitlarda alan hic yazilmamis olabilir. */
  address: string;
  /** Fatura alanlari; eski kayitlarda yok. */
  taxOffice?: string;
  district?: string;
  email?: string;
  /** Varsayilan vade (gun). Fatura formunda vade tarihini doldurur. */
  paymentTermDays?: number | null;
  /** VKN (10 hane) veya TC kimlik (11 hane). Bos birakilabilir. */
  taxNumber: string;
  /** Cari hesabın para birimi. Eski kayıtlarda yok — okurken TRY varsayılır. */
  currency?: Currency;
  balance: number;
  note: string | null;
  transactions: CustomerTransactionDocument[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerTransactionResponse {
  id: string;
  at: string;
  actorName: string;
  type: TransactionType;
  amount: number;
  message: string;
}

export interface CustomerResponse {
  id: string;
  code: string;
  name: string;
  type: CustomerType;
  phone: string;
  city: string;
  address: string;
  taxOffice: string;
  district: string;
  email: string;
  paymentTermDays: number | null;
  taxNumber: string;
  currency: Currency;
  balance: number;
  createdAt: string;
  updatedAt: string;
  note: string | null;
  transactions: CustomerTransactionResponse[];
}

export type CurrencyTotals = Partial<Record<Currency, number>>;

export interface CustomerStatsResponse {
  total: number;
  receivableByCurrency: CurrencyTotals;
  payableByCurrency: CurrencyTotals;
}

export interface CustomerListFilters extends PaginationInput {
  search?: string;
  tone?: CustomerTone | 'hepsi';
  type?: CustomerType | 'hepsi';
  sort?: CustomerSort;
  limit?: number;
}

export interface CreateCustomerInput {
  organizationId: ObjectId;
  name: string;
  type: CustomerType;
  currency: Currency;
  phone: string;
  city: string;
  address: string;
  taxOffice: string;
  district: string;
  email: string;
  paymentTermDays: number | null;
  taxNumber: string;
  note: string | null;
}

export interface UpdateCustomerInput {
  name?: string;
  type?: CustomerType;
  currency?: Currency;
  phone?: string;
  city?: string;
  address?: string;
  taxOffice?: string;
  district?: string;
  email?: string;
  paymentTermDays?: number | null;
  taxNumber?: string;
  note?: string | null;
}

export interface AddTransactionInput {
  type: ManualTransactionType;
  amount: number;
  note: string | null;
  actorName: string;
}
