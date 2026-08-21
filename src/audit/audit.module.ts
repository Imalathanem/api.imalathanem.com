import { Global, Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { AuditController } from './audit.controller';
import { AuditInterceptor } from './audit.interceptor';
import { AuditService } from './audit.service';

/**
 * Global: interceptor APP_INTERCEPTOR olarak baglaniyor ve her modulun
 * controller'ini kapsiyor; bagimliliklarinin her yerde cozulmesi gerekiyor.
 */
@Global()
@Module({
  imports: [UsersModule],
  controllers: [AuditController],
  providers: [AuditService, AuditInterceptor],
  exports: [AuditService, AuditInterceptor],
})
export class AuditModule {}
