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
  /** Eski kayitlarda yok. */
  billing?: OrganizationBilling | null;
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
  billing: OrganizationBilling | null;
}

/** Faturanin satici blogu. Ayarlardan doldurulur; eksikse fatura kesilemez. */
export interface OrganizationBilling {
  legalName: string;
  /** VKN (10) veya TCKN (11) */
  taxNumber: string;
  taxOffice: string;
  address: string;
  district: string;
  city: string;
  phone: string;
  email: string;
  iban: string | null;
  /** Ic kayit fatura seri oneki, 3 buyuk harf. */
  invoiceSeries: string;
}

export function isBillingComplete(
  billing: OrganizationBilling | null | undefined,
): billing is OrganizationBilling {
  return Boolean(
    billing &&
    billing.legalName &&
    billing.taxNumber &&
    billing.taxOffice &&
    billing.address &&
    billing.city,
  );
}
