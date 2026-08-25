import { ObjectId } from 'mongodb';
import { PaginationInput } from '../../common/pagination/pagination';
import {
  QuoteStatus,
  WorkOrderSort,
  WorkOrderStatus,
  WorkOrderUnit,
} from '../../common/work-order/work-order.constants';

export type WorkOrderActivityType = 'created' | 'status' | 'note' | 'quote';

export interface WorkOrderQuoteDocument {
  id: string;
  /** Is emri icinde sirali teklif numarasi; ekleme sirasinda atomik uretilir. */
  no: number;
  title: string;
  amount: number;
  validUntil: Date | null;
  note: string | null;
  status: QuoteStatus;
  createdAt: Date;
  createdBy: string;
  decidedAt: Date | null;
  decidedBy: string | null;
}

export interface WorkOrderQuoteResponse {
  id: string;
  no: number;
  title: string;
  amount: number;
  validUntil: string | null;
  note: string | null;
  status: QuoteStatus;
  createdAt: string;
  createdBy: string;
  decidedAt: string | null;
  decidedBy: string | null;
}

export interface WorkOrderActivityDocument {
  id: string;
  at: Date;
  actorName: string;
  type: WorkOrderActivityType;
  message: string;
}

export interface WorkOrderDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  code: string;
  /** Cari karta referans. Eski kayitlarda null olabilir. */
  customerId: ObjectId | null;
  customerName: string;
  /** Stok kartina referans. Serbest metinle acilan eski kayitlarda null. */
  productId: ObjectId | null;
  productName: string;
  /** Acilista girilmemis olabilir; sonradan duzenleme ile doldurulur. */
  quantity: number | null;
  unit: WorkOrderUnit | null;
  status: WorkOrderStatus;
  progress: number;
  dueDate: Date;
  assigneeName: string | null;
  note: string | null;
  quotes: WorkOrderQuoteDocument[];
  /**
   * Onayli teklifin id'si ve tutari. Ikisi de quotes dizisinden turetilir —
   * guncelleme tek bir aggregation pipeline icinde yapildigi icin dizi ile
   * bu alanlar hicbir zaman celiskiye dusemez.
   */
  approvedQuoteId: string | null;
  approvedAmount: number | null;
  activity: WorkOrderActivityDocument[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkOrderActivityResponse {
  id: string;
  at: string;
  actorName: string;
  type: WorkOrderActivityType;
  message: string;
}

export interface WorkOrderResponse {
  id: string;
  code: string;
  customerId: string | null;
  customerName: string;
  productId: string | null;
  productName: string;
  quantity: number | null;
  unit: WorkOrderUnit | null;
  status: WorkOrderStatus;
  progress: number;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
  assigneeName: string | null;
  note: string | null;
  quotes: WorkOrderQuoteResponse[];
  approvedQuoteId: string | null;
  approvedAmount: number | null;
  activity: WorkOrderActivityResponse[];
}

export interface AddQuoteInput {
  title: string;
  amount: number;
  validUntil: Date | null;
  note: string | null;
  actorName: string;
}

export interface WorkOrderStatsResponse {
  open: number;
  running: number;
  shipping: number;
  completed: number;
}

export interface WorkOrderListFilters extends PaginationInput {
  search?: string;
  customerId?: ObjectId;
  status?: WorkOrderStatus | 'hepsi';
  sort?: WorkOrderSort;
  limit?: number;
}

export interface UpdateWorkOrderInput {
  customerId?: ObjectId | null;
  customerName?: string;
  productId?: ObjectId | null;
  productName?: string;
  quantity?: number | null;
  unit?: WorkOrderUnit | null;
  dueDate?: Date;
  assigneeName?: string | null;
  note?: string | null;
}

export interface CreateWorkOrderInput {
  organizationId: ObjectId;
  customerId: ObjectId | null;
  customerName: string;
  productId: ObjectId | null;
  productName: string;
  quantity: number | null;
  unit: WorkOrderUnit | null;
  dueDate: Date;
  assigneeName: string | null;
  note: string | null;
  actorName: string;
}
