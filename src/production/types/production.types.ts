import { ObjectId } from 'mongodb';
import { PaginationInput } from '../../common/pagination/pagination';
import {
  ProductionSort,
  ProductionStatus,
  ProductionUnit,
} from '../../common/production/production.constants';

export type ProductionActivityType = 'created' | 'status' | 'note';

export interface ProductionActivityDocument {
  id: string;
  at: Date;
  actorName: string;
  type: ProductionActivityType;
  message: string;
}

export interface ProductionDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  code: string;
  productName: string;
  quantity: number;
  unit: ProductionUnit;
  status: ProductionStatus;
  progress: number;
  dueDate: Date;
  assigneeName: string | null;
  /** Bagli is emri. Denormalize kod liste sorgusunu join'siz tutar. */
  workOrderId: ObjectId | null;
  workOrderCode: string | null;
  note: string | null;
  activity: ProductionActivityDocument[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductionActivityResponse {
  id: string;
  at: string;
  actorName: string;
  type: ProductionActivityType;
  message: string;
}

export interface ProductionResponse {
  id: string;
  code: string;
  productName: string;
  quantity: number;
  unit: ProductionUnit;
  status: ProductionStatus;
  progress: number;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
  assigneeName: string | null;
  workOrderId: string | null;
  workOrderCode: string | null;
  note: string | null;
  activity: ProductionActivityResponse[];
}

export interface ProductionStatsResponse {
  queued: number;
  running: number;
  quality: number;
  completed: number;
}

export interface ProductionListFilters extends PaginationInput {
  search?: string;
  status?: ProductionStatus | 'hepsi';
  workOrderId?: ObjectId;
  sort?: ProductionSort;
  limit?: number;
}

export interface CreateProductionInput {
  organizationId: ObjectId;
  productName: string;
  quantity: number;
  unit: ProductionUnit;
  dueDate: Date;
  assigneeName: string | null;
  workOrderId: ObjectId | null;
  workOrderCode: string | null;
  note: string | null;
  actorName: string;
}

export interface UpdateProductionInput {
  productName?: string;
  quantity?: number;
  unit?: ProductionUnit;
  dueDate?: Date;
  assigneeName?: string | null;
  note?: string | null;
}
