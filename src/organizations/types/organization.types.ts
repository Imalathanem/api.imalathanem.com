import { ObjectId } from 'mongodb';
import {
  MemberRole,
  ProcessStep,
} from '../../common/process/process.constants';

export type OrganizationStatus = 'active' | 'disabled';

export interface OrganizationDocument {
  _id: ObjectId;
  name: string;
  slug: string;
  status: OrganizationStatus;
  processSteps: ProcessStep[] | null;
  processConfiguredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationResponse {
  id: string;
  name: string;
  slug: string;
  processSteps: ProcessStep[] | null;
  processConfiguredAt: string | null;
  availableRoles: MemberRole[];
}
