import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AuthenticatedUser } from '../types/auth.types';

@Injectable()
export class OwnerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<{ user: AuthenticatedUser }>();

    if (request.user?.role !== 'owner') {
      throw new ForbiddenException('Bu işlem yalnızca sahip için izinlidir');
    }

    return true;
  }
}
