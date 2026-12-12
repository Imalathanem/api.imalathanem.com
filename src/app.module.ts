import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { CashAccountsModule } from './cash-accounts/cash-accounts.module';
import { PaymentsModule } from './payments/payments.module';
import { InvoicesModule } from './invoices/invoices.module';
import { CustomersModule } from './customers/customers.module';
import { validateEnv } from './config/env.validation';
import { DevicesModule } from './devices/devices.module';
import { FilesModule } from './files/files.module';
import { NotificationsModule } from './notifications/notifications.module';
import { HealthController } from './health/health.controller';
import { IdempotencyInterceptor } from './idempotency/idempotency.interceptor';
import { DatabaseModule } from './database/database.module';
import { LedgerModule } from './ledger/ledger.module';
import { OpsModule } from './ops/ops.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { ProductionModule } from './production/production.module';
import { ReportsModule } from './reports/reports.module';
import { ShippingModule } from './shipping/shipping.module';
import { StockModule } from './stock/stock.module';
import { StorageModule } from './storage/storage.module';
import { UsersModule } from './users/users.module';
import { WorkOrdersModule } from './work-orders/work-orders.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 100,
      },
    ]),
    DatabaseModule,
    StorageModule,
    AuditModule,
    OrganizationsModule,
    OpsModule,
    UsersModule,
    AuthModule,
    LedgerModule,
    CustomersModule,
    InvoicesModule,
    PaymentsModule,
    CashAccountsModule,
    StockModule,
    WorkOrdersModule,
    ProductionModule,
    ShippingModule,
    ReportsModule,
    FilesModule,
    DevicesModule,
    NotificationsModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      // Denetimden once: tekrar gelen istek (ayni Idempotency-Key) islem
      // yapmadan doner ve denetim kaydina ikinci kez yazilmaz.
      provide: APP_INTERCEPTOR,
      useClass: IdempotencyInterceptor,
    },
    {
      // Yazma isteklerini denetim kaydina cevirir; okuma isteklerine dokunmaz.
      provide: APP_INTERCEPTOR,
      useClass: AuditInterceptor,
    },
  ],
})
export class AppModule {}
