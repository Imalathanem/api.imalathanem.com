import { ObjectId } from 'mongodb';

export type SessionRevokeReason =
  'logout' | 'user' | 'reuse' | 'disabled' | 'password';

/**
 * Cihaz basina bir oturum. Refresh tokenin kendisi saklanmaz; yalnizca
 * gizli kisminin SHA-256 ozeti tutulur (32 bayt rastgele: yavas hash gereksiz).
 */
export interface SessionDocument {
  _id: ObjectId;
  userId: ObjectId;
  organizationId: ObjectId;
  tokenHash: string;
  /** Bir onceki donusumdeki ozet; tekrar gelirse token calinmis olabilir. */
  previousTokenHash: string | null;
  rotatedAt: Date | null;
  userAgent: string;
  ip: string;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokeReason: SessionRevokeReason | null;
  /** Bu cihazin Expo bildirim anahtari; oturumla birlikte gecersizlesir. */
  pushToken?: string | null;
  pushPlatform?: 'ios' | 'android' | null;
}

export interface SessionMeta {
  userAgent: string;
  ip: string;
}

export interface SessionResponse {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}
