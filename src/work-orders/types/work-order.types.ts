import { ObjectId } from 'mongodb';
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

export interface WorkOrderListFilters {
  search?: string;
  customerId?: ObjectId;
  status?: WorkOrderStatus | 'hepsi';
  sort?: WorkOrderSort;
  limit?: number;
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
