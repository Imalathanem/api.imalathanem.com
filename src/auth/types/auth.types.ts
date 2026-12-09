import { Permission } from '../../common/access/permissions';
import { OrganizationResponse } from '../../organizations/types/organization.types';
import { UserResponse, UserRole } from '../../users/types/user.types';

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
}

export interface AuthSessionResponse extends AuthTokensResponse {
  user: UserResponse;
  organization: OrganizationResponse;
}

export interface AccessTokenPayload {
  sub: string;
  /** Oturum kimligi: oturum iptal edilince access token da gecersizlesir. */
  sid: string;
  organizationId: string;
  role: UserRole;
}

export interface AuthenticatedUser {
  userId: string;
  sessionId: string;
  organizationId: string;
  role: UserRole;
  permissions?: Permission[];
}
