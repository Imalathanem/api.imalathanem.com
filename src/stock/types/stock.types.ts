import { ObjectId } from 'mongodb';
import { PaginationInput } from '../../common/pagination/pagination';
import {
  StockMovementType,
  StockSort,
  StockTone,
  StockUnit,
} from '../../common/stock/stock.constants';

/** 'created' yalnızca açılış kaydı için; kullanıcı hareketleri giriş/çıkıştır. */
export type StockMovementKind = StockMovementType | 'created';

export interface StockMovementDocument {
  id: string;
  at: Date;
  actorName: string;
  type: StockMovementKind;
  quantity: number;
  message: string;
}

export interface StockDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  code: string;
  name: string;
  sku: string;
  quantity: number;
  unit: StockUnit;
  minLevel: number;
  location: string;
  note: string | null;
  movements: StockMovementDocument[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StockMovementResponse {
  id: string;
  at: string;
  actorName: string;
  type: StockMovementKind;
  quantity: number;
  message: string;
}

export interface StockResponse {
  id: string;
  code: string;
  name: string;
  sku: string;
  quantity: number;
  unit: StockUnit;
  minLevel: number;
  location: string;
  createdAt: string;
  updatedAt: string;
  note: string | null;
  movements: StockMovementResponse[];
}

export interface StockStatsResponse {
  total: number;
  critical: number;
  empty: number;
}

export interface StockListFilters extends PaginationInput {
  search?: string;
  tone?: StockTone | 'hepsi';
  sort?: StockSort;
  limit?: number;
}

export interface CreateStockInput {
  organizationId: ObjectId;
  name: string;
  sku: string;
  quantity: number;
  unit: StockUnit;
  minLevel: number;
  location: string;
  note: string | null;
  actorName: string;
}

export interface UpdateStockInput {
  name?: string;
  sku?: string;
  unit?: StockUnit;
  minLevel?: number;
  location?: string;
  note?: string | null;
}

export interface AddStockMovementInput {
  type: StockMovementType;
  quantity: number;
  note: string | null;
  actorName: string;
}
