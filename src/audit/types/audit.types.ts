import { ObjectId } from 'mongodb';
import { UserRole } from '../../users/types/user.types';

export const AUDIT_ACTIONS = [
  'create',
  'update',
  'delete',
  'status',
  'movement',
  'transaction',
  'note',
  'upload',
  'quote',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = [
  'customer',
  'work_order',
  'stock',
  'production',
  'shipment',
  'user',
  'organization',
  'file',
  'invoice',
  'payment',
  'cash_account',
] as const;

export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

export interface AuditDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  at: Date;
  actorUserId: ObjectId;
  actorName: string;
  actorRole: UserRole;
  action: AuditAction;
  entity: AuditEntity;
  entityId: ObjectId | null;
  /** Insan tarafindan okunabilir referans: IE-2026-0001 gibi. */
  entityCode: string | null;
  summary: string;
  /** Istek govdesi; sifre benzeri alanlar temizlenmis halde. */
  payload: Record<string, unknown> | null;
}

export interface AuditResponse {
  id: string;
  at: string;
  actorName: string;
  actorRole: UserRole;
  action: AuditAction;
  entity: AuditEntity;
  entityId: string | null;
  entityCode: string | null;
  summary: string;
  payload: Record<string, unknown> | null;
}

export interface AuditListFilters {
  entity?: AuditEntity;
  entityId?: ObjectId;
  action?: AuditAction;
  actorUserId?: ObjectId;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface RecordAuditInput {
  organizationId: ObjectId;
  actorUserId: ObjectId;
  actorName: string;
  actorRole: UserRole;
  action: AuditAction;
  entity: AuditEntity;
  entityId: ObjectId | null;
  entityCode: string | null;
  summary: string;
  payload: Record<string, unknown> | null;
}
