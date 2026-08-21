import { ObjectId } from 'mongodb';
import { PaginationInput } from '../../common/pagination/pagination';
import {
  WorkOrderSort,
  WorkOrderStatus,
  WorkOrderUnit,
} from '../../common/work-order/work-order.constants';

export type WorkOrderActivityType = 'created' | 'status' | 'note';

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
  productName: string;
  quantity: number;
  unit: WorkOrderUnit;
  status: WorkOrderStatus;
  progress: number;
  dueDate: Date;
  assigneeName: string | null;
  note: string | null;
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
  productName: string;
  quantity: number;
  unit: WorkOrderUnit;
  status: WorkOrderStatus;
  progress: number;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
  assigneeName: string | null;
  note: string | null;
  activity: WorkOrderActivityResponse[];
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
  productName?: string;
  quantity?: number;
  unit?: WorkOrderUnit;
  dueDate?: Date;
  assigneeName?: string | null;
  note?: string | null;
}

export interface CreateWorkOrderInput {
  organizationId: ObjectId;
  customerId: ObjectId | null;
  customerName: string;
  productName: string;
  quantity: number;
  unit: WorkOrderUnit;
  dueDate: Date;
  assigneeName: string | null;
  note: string | null;
  actorName: string;
}
