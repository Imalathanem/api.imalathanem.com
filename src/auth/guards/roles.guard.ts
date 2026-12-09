import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  hasPermission,
  Permission,
  PERMISSIONS_KEY,
} from '../../common/access/permissions';
import { UserRole } from '../../users/types/user.types';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { AuthenticatedUser } from '../types/auth.types';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowedRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    const request = context
      .switchToHttp()
      .getRequest<{ user: AuthenticatedUser }>();
    const user = request.user;

    if (user?.role === 'custom') {
      const permissions = this.reflector.getAllAndOverride<Permission[]>(
        PERMISSIONS_KEY,
        [context.getHandler(), context.getClass()],
      );
      const ownerOnly =
        allowedRoles?.length === 1 && allowedRoles[0] === 'owner';
      if (
        !ownerOnly &&
        permissions?.every((permission) => hasPermission(user, permission))
      ) {
        return true;
      }
    } else if (
      !allowedRoles?.length ||
      (user && allowedRoles.includes(user.role))
    ) {
      return true;
    }

    throw new ForbiddenException('Bu işlem için yetkiniz yok');
  }
}
