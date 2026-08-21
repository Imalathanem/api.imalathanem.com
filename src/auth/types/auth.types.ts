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
  organizationId: string;
  role: UserRole;
}

export interface AuthenticatedUser {
  userId: string;
  organizationId: string;
  role: UserRole;
}
