import { ObjectId } from 'mongodb';
import { MemberRole } from '../../common/process/process.constants';

export type UserRole = 'owner' | MemberRole;
export type UserStatus = 'active' | 'disabled';

export interface UserDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  email: string;
  passwordHash: string;
  name: string;
  phone: string;
  role: UserRole;
  status: UserStatus;
  refreshTokenHash: string | null;
  refreshTokenExpiresAt: Date | null;
  /** Kilide kadar sayilan ardisik hatali giris. Eski kayitlarda yok. */
  failedLoginCount?: number;
  /** Bu tarihe kadar giris kapali. Eski kayitlarda yok. */
  lockedUntil?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserResponse {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  status: UserStatus;
  organizationId: string;
}

export interface CreateUserInput {
  organizationId: ObjectId;
  email: string;
  passwordHash: string;
  name: string;
  phone: string;
  role: UserRole;
}
