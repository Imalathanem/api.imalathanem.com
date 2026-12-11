import { ObjectId } from 'mongodb';
import { MemberRole } from '../../common/process/process.constants';

import { Permission } from '../../common/access/permissions';

export type UserRole = 'owner' | 'custom' | MemberRole;
export type UserStatus = 'active' | 'disabled';

export type InvitationChannel = 'email' | 'sms';

export interface MemberInvitation {
  tokenHash: string;
  channel: InvitationChannel;
  destination: string;
  expiresAt: Date;
}

export interface UserDocument {
  invitation?: MemberInvitation;
  verifiedInvitationChannel?: InvitationChannel;
  verifiedPhone?: string;
  _id: ObjectId;
  organizationId: ObjectId;
  email?: string;
  passwordHash?: string;
  name: string;
  phone?: string;
  role: UserRole;
  roleId?: ObjectId;
  status: UserStatus;
  /** Kilide kadar sayilan ardisik hatali giris. Eski kayitlarda yok. */
  failedLoginCount?: number;
  /** Bu tarihe kadar giris kapali. Eski kayitlarda yok. */
  lockedUntil?: Date | null;
  /** Kayitta kosullarin onaylandigi an (KVKK ispati). Ekip uyelerinde yok. */
  termsAcceptedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserResponse {
  invitationPending: boolean;
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  roleId?: string;
  roleName?: string;
  permissions?: Permission[];
  status: UserStatus;
  organizationId: string;
}

export interface CreateUserInput {
  organizationId: ObjectId;
  email?: string;
  passwordHash?: string;
  name: string;
  phone?: string;
  role: UserRole;
  roleId?: ObjectId;
  termsAcceptedAt?: Date;
}
