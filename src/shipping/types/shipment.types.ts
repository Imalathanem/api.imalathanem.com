import { ObjectId } from 'mongodb';
import { PaginationInput } from '../../common/pagination/pagination';
import {
  ShipmentSort,
  ShipmentStatus,
} from '../../common/shipping/shipping.constants';

export type ShipmentActivityType = 'created' | 'status' | 'note';

export interface ShipmentActivityDocument {
  id: string;
  at: Date;
  actorName: string;
  type: ShipmentActivityType;
  message: string;
}

export interface ShipmentDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  code: string;
  /** Cari karta referans; serbest metinle acilan kayitlarda null. */
  customerId: ObjectId | null;
  customerName: string;
  address: string;
  packageCount: number;
  vehiclePlate: string | null;
  /** Ekipten secilen sofor; denormalize ad listede join'i onler. */
  driverUserId: ObjectId | null;
  driverName: string | null;
  status: ShipmentStatus;
  dueDate: Date;
  workOrderId: ObjectId | null;
  workOrderCode: string | null;
  note: string | null;
  activity: ShipmentActivityDocument[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShipmentActivityResponse {
  id: string;
  at: string;
  actorName: string;
  type: ShipmentActivityType;
  message: string;
}

export interface ShipmentResponse {
  id: string;
  code: string;
  customerId: string | null;
  customerName: string;
  address: string;
  packageCount: number;
  vehiclePlate: string | null;
  driverUserId: string | null;
  driverName: string | null;
  status: ShipmentStatus;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
  workOrderId: string | null;
  workOrderCode: string | null;
  note: string | null;
  activity: ShipmentActivityResponse[];
}

export interface ShipmentStatsResponse {
  preparing: number;
  inTransit: number;
  delivered: number;
}

export interface ShipmentListFilters extends PaginationInput {
  search?: string;
  status?: ShipmentStatus | 'hepsi';
  customerId?: ObjectId;
  workOrderId?: ObjectId;
  sort?: ShipmentSort;
  limit?: number;
}

export interface CreateShipmentInput {
  organizationId: ObjectId;
  customerId: ObjectId | null;
  customerName: string;
  address: string;
  packageCount: number;
  dueDate: Date;
  vehiclePlate: string | null;
  driverUserId: ObjectId | null;
  driverName: string | null;
  workOrderId: ObjectId | null;
  workOrderCode: string | null;
  note: string | null;
  actorName: string;
}

export interface UpdateShipmentInput {
  address?: string;
  packageCount?: number;
  dueDate?: Date;
  vehiclePlate?: string | null;
  driverUserId?: ObjectId | null;
  driverName?: string | null;
  note?: string | null;
}
