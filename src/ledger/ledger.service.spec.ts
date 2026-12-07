import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { Db, MongoClient, ObjectId } from 'mongodb';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { CustomerDocument } from '../customers/types/customer.types';
import { DatabaseService } from '../database/database.service';
import { LEDGER_ENTRIES_COLLECTION } from './documents/ledger-entry.document';
import { LedgerService } from './ledger.service';

describe('LedgerService syncQuoteFatura', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: LedgerService;

  const organizationId = new ObjectId();
  const customerId = new ObjectId();
  const workOrderId = new ObjectId();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());

    await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .createIndex({ organizationId: 1, id: 1 }, { unique: true });

    service = new LedgerService({
      getCatalogDb: () => db,
    } as unknown as DatabaseService);
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(LEDGER_ENTRIES_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).deleteMany({});

    const now = new Date();
    const customer: CustomerDocument = {
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Test Müşteri',
      type: 'musteri',
      phone: '',
      city: '',
      address: '',
      taxNumber: '',
      balance: 0,
      note: null,
      transactions: [],
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await db
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION)
      .insertOne(customer);
  });

  it('cari yoksa muhasebe yazmaz', async () => {
    const result = await service.syncQuoteFatura({
      organizationId,
      customerId: null,
      workOrderId,
      workOrderCode: 'İE-2026-0001',
      approvedQuoteId: 'q-1',
      approvedAmount: 1000,
      actorName: 'Burak',
    });

    expect(result).toEqual({ ok: false, reason: 'no_customer' });
    expect(
      await db.collection(LEDGER_ENTRIES_COLLECTION).countDocuments(),
    ).toBe(0);
  });

  it('onayda fatura acar ve bakiyeyi artirir', async () => {
    const result = await service.syncQuoteFatura({
      organizationId,
      customerId,
      workOrderId,
      workOrderCode: 'İE-2026-0001',
      approvedQuoteId: 'q-1',
      approvedAmount: 1500,
      actorName: 'Burak',
    });

    expect(result.ok).toBe(true);
    expect(result.reason).toBe('synced');

    const entries = await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .find({})
      .toArray();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: 'fatura',
      amount: 1500,
      source: 'quote_approval',
      status: 'posted',
      quoteId: 'q-1',
    });

    const customer = await db
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION)
      .findOne({ _id: customerId });
    expect(customer?.balance).toBe(1500);
  });

  it('teklif degisince eski faturayi iptal edip yenisini acar', async () => {
    await service.syncQuoteFatura({
      organizationId,
      customerId,
      workOrderId,
      workOrderCode: 'İE-2026-0001',
      approvedQuoteId: 'q-1',
      approvedAmount: 1000,
      actorName: 'Burak',
    });

    const result = await service.syncQuoteFatura({
      organizationId,
      customerId,
      workOrderId,
      workOrderCode: 'İE-2026-0001',
      approvedQuoteId: 'q-2',
      approvedAmount: 1200,
      actorName: 'Burak',
    });

    expect(result.reason).toBe('synced');

    const entries = await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .find({})
      .sort({ at: 1 })
      .toArray();
    expect(entries).toHaveLength(3);

    const reversed = entries.find(
      (e) => e.source === 'quote_approval' && e.quoteId === 'q-1',
    );
    const iptal = entries.find((e) => e.type === 'iptal');
    const yeni = entries.find(
      (e) => e.source === 'quote_approval' && e.quoteId === 'q-2',
    );

    expect(reversed?.status).toBe('reversed');
    expect(iptal?.amount).toBe(1000);
    expect(yeni?.amount).toBe(1200);
    expect(yeni?.status).toBe('posted');

    const customer = await db
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION)
      .findOne({ _id: customerId });
    expect(customer?.balance).toBe(1200);
  });

  it('onay kalkinca faturayi iptal eder', async () => {
    await service.syncQuoteFatura({
      organizationId,
      customerId,
      workOrderId,
      workOrderCode: 'İE-2026-0001',
      approvedQuoteId: 'q-1',
      approvedAmount: 800,
      actorName: 'Burak',
    });

    const result = await service.syncQuoteFatura({
      organizationId,
      customerId,
      workOrderId,
      workOrderCode: 'İE-2026-0001',
      approvedQuoteId: null,
      approvedAmount: null,
      actorName: 'Burak',
    });

    expect(result.reason).toBe('reversed');

    const customer = await db
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION)
      .findOne({ _id: customerId });
    expect(customer?.balance).toBe(0);
  });
});
