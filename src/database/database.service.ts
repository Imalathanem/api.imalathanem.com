import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientSession, Db, MongoClient, MongoServerError } from 'mongodb';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly client: MongoClient;
  private readonly catalogDb: Db;

  constructor(private readonly configService: ConfigService) {
    const uri = this.configService.getOrThrow<string>('MONGODB_URI');
    const catalogDbName =
      this.configService.get<string>('MONGODB_CATALOG_DB') ?? 'hane_katalog';

    this.client = new MongoClient(uri);
    this.catalogDb = this.client.db(catalogDbName);
  }

  getCatalogDb(): Db {
    return this.catalogDb;
  }

  /**
   * Birden cok koleksiyona yazan muhasebe islemleri icin. Hata firlarsa
   * transaction geri alinir; withTransaction gecici hatalarda yeniden dener,
   * bu yuzden fn yan etkisiz (yalniz DB yazan) olmali.
   */
  async withTransaction<T>(
    fn: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const session = this.client.startSession();
    try {
      let result!: T;
      await session.withTransaction(async () => {
        result = await fn(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async onModuleInit(): Promise<void> {
    await this.client.connect();
    await this.ensureIndexes();
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.close();
  }

  private async ensureIndexes(): Promise<void> {
    const users = this.catalogDb.collection('users');
    await users.createIndex(
      { email: 1 },
      {
        name: 'users_email_present_unique',
        unique: true,
        partialFilterExpression: { email: { $type: 'string' } },
      },
    );
    if ((await users.indexes()).some(({ name }) => name === 'email_1')) {
      try {
        await users.dropIndex('email_1');
      } catch (error) {
        if (!(error instanceof MongoServerError) || error.code !== 27)
          throw error;
      }
    }
    await users.createIndex(
      { verifiedPhone: 1 },
      {
        unique: true,
        partialFilterExpression: { verifiedPhone: { $type: 'string' } },
      },
    );
    await users.createIndex({ 'invitation.tokenHash': 1 }, { sparse: true });
    await this.catalogDb
      .collection('organizations')
      .createIndex({ slug: 1 }, { unique: true });
    await this.catalogDb.collection('users').createIndex({ organizationId: 1 });
    await this.catalogDb
      .collection('roles')
      .createIndex({ organizationId: 1, nameKey: 1 }, { unique: true });
    await this.catalogDb
      .collection('work_orders')
      .createIndex({ organizationId: 1, createdAt: -1 });
    await this.catalogDb
      .collection('work_orders')
      .createIndex({ organizationId: 1, code: 1 }, { unique: true });
    await this.catalogDb
      .collection('work_orders')
      .createIndex({ organizationId: 1, customerId: 1 });
    await this.catalogDb
      .collection('customers')
      .createIndex({ organizationId: 1, updatedAt: -1 });
    await this.catalogDb
      .collection('customers')
      .createIndex({ organizationId: 1, code: 1 }, { unique: true });
    await this.catalogDb
      .collection('stock_items')
      .createIndex({ organizationId: 1, updatedAt: -1 });
    await this.catalogDb
      .collection('stock_items')
      .createIndex({ organizationId: 1, code: 1 }, { unique: true });
    await this.catalogDb
      .collection('stock_items')
      .createIndex({ organizationId: 1, sku: 1 }, { unique: true });
    await this.catalogDb
      .collection('production_jobs')
      .createIndex({ organizationId: 1, createdAt: -1 });
    await this.catalogDb
      .collection('production_jobs')
      .createIndex({ organizationId: 1, code: 1 }, { unique: true });
    await this.catalogDb
      .collection('production_jobs')
      .createIndex({ organizationId: 1, workOrderId: 1 });
    await this.catalogDb
      .collection('shipments')
      .createIndex({ organizationId: 1, createdAt: -1 });
    await this.catalogDb
      .collection('shipments')
      .createIndex({ organizationId: 1, code: 1 }, { unique: true });
    await this.catalogDb
      .collection('shipments')
      .createIndex({ organizationId: 1, customerId: 1 });
    await this.catalogDb
      .collection('shipments')
      .createIndex({ organizationId: 1, workOrderId: 1 });
    await this.catalogDb
      .collection('audit_logs')
      .createIndex({ organizationId: 1, at: -1 });
    await this.catalogDb
      .collection('audit_logs')
      .createIndex({ organizationId: 1, entity: 1, entityId: 1, at: -1 });
    await this.catalogDb.collection('files').createIndex({
      organizationId: 1,
      ownerEntity: 1,
      ownerId: 1,
      createdAt: -1,
    });
    await this.catalogDb
      .collection('files')
      .createIndex({ organizationId: 1, key: 1 }, { unique: true });
    await this.catalogDb
      .collection('ledger_entries')
      .createIndex({ organizationId: 1, customerId: 1, at: -1 });
    await this.catalogDb
      .collection('ledger_entries')
      .createIndex({ organizationId: 1, workOrderId: 1, source: 1, status: 1 });
    await this.catalogDb
      .collection('ledger_entries')
      .createIndex({ organizationId: 1, id: 1 }, { unique: true });
    await this.catalogDb
      .collection('sessions')
      .createIndex({ userId: 1, revokedAt: 1, lastUsedAt: -1 });
    await this.catalogDb
      .collection('password_resets')
      .createIndex({ tokenHash: 1 }, { unique: true });
    // Sifirlama baglantilari bir gun sonra silinir (saatlik sinir icin yeterli).
    await this.catalogDb
      .collection('password_resets')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });
    await this.catalogDb
      .collection('password_resets')
      .createIndex({ userId: 1, usedAt: 1 });
    await this.catalogDb
      .collection('rate_limits')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.catalogDb
      .collection('idempotency_keys')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.catalogDb
      .collection('sessions')
      .createIndex({ pushToken: 1 }, { sparse: true });
    // Suresi dolan oturumlar kendiliginden silinir.
    await this.catalogDb
      .collection('sessions')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.catalogDb
      .collection('invoices')
      .createIndex({ organizationId: 1, issueDate: -1 });
    await this.catalogDb
      .collection('invoices')
      .createIndex({ organizationId: 1, customerId: 1, status: 1 });
    await this.catalogDb
      .collection('invoices')
      .createIndex({ organizationId: 1, workOrderId: 1 });
    await this.catalogDb.collection('invoices').createIndex(
      { organizationId: 1, number: 1 },
      {
        unique: true,
        partialFilterExpression: { number: { $type: 'string' } },
      },
    );
    await this.catalogDb
      .collection('counters')
      .createIndex({ organizationId: 1, key: 1 }, { unique: true });
    await this.catalogDb
      .collection('cash_accounts')
      .createIndex({ organizationId: 1, archivedAt: 1 });
    await this.catalogDb
      .collection('cash_accounts')
      .createIndex(
        { organizationId: 1, isDefault: 1 },
        { unique: true, partialFilterExpression: { isDefault: true } },
      );
    await this.catalogDb
      .collection('cash_movements')
      .createIndex({ organizationId: 1, accountId: 1, at: -1 });
    await this.catalogDb
      .collection('payments')
      .createIndex({ organizationId: 1, date: -1 });
    await this.catalogDb
      .collection('payments')
      .createIndex({ organizationId: 1, customerId: 1, date: -1 });
  }
}
