import { Db, MongoClient, ObjectId } from 'mongodb';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { LEDGER_ENTRIES_COLLECTION } from './documents/ledger-entry.document';
import { LedgerService } from './ledger.service';

describe('LedgerService transaction ve ters kayit', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: LedgerService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .createIndex({ organizationId: 1, id: 1 }, { unique: true });
    service = new LedgerService(fakeDatabase(client, db));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(LEDGER_ENTRIES_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Tedarikci',
      type: 'tedarikci',
      balance: 0,
      currency: 'TRY',
      deletedAt: null,
    });
  });

  const balance = async () =>
    (await db.collection(CUSTOMERS_COLLECTION).findOne({ _id: customerId }))
      ?.balance as number;

  it('alis faturasi bakiyeyi azaltir, ters kaydi geri getirir', async () => {
    const entry = await service.post({
      organizationId,
      customerId,
      type: 'alis_faturasi',
      amount: 150,
      actorName: 'Test',
      source: 'invoice',
      invoiceId: new ObjectId(),
    });
    expect(await balance()).toBe(-150);

    const reversal = await service.reverse({
      organizationId,
      entryId: entry.id,
      actorName: 'Test',
      source: 'invoice_reversal',
      message: 'İptal',
    });

    expect(reversal.type).toBe('ters_kayit');
    expect(reversal.reversesEntryId).toBe(entry.id);
    expect(await balance()).toBe(0);
    const original = await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .findOne({ id: entry.id });
    expect(original?.status).toBe('reversed');
  });

  it('transaction icinde hata olursa hareket ve bakiye geri alinir', async () => {
    const database = fakeDatabase(client, db);

    await expect(
      database.withTransaction(async (session) => {
        await service.post({
          organizationId,
          customerId,
          type: 'fatura',
          amount: 100,
          actorName: 'Test',
          source: 'invoice',
          session,
        });
        throw new Error('sonraki adim patladi');
      }),
    ).rejects.toThrow('sonraki adim patladi');

    expect(await balance()).toBe(0);
    expect(
      await db.collection(LEDGER_ENTRIES_COLLECTION).countDocuments({}),
    ).toBe(0);
  });

  it('ters kaydi iki kez yapmaz', async () => {
    const entry = await service.post({
      organizationId,
      customerId,
      type: 'fatura',
      amount: 50,
      actorName: 'Test',
      source: 'invoice',
    });
    const input = {
      organizationId,
      entryId: entry.id,
      actorName: 'Test',
      source: 'invoice_reversal' as const,
      message: 'İptal',
    };
    await service.reverse(input);

    await expect(service.reverse(input)).rejects.toThrow(
      'Hareket zaten iptal edilmiş',
    );
  });
});
