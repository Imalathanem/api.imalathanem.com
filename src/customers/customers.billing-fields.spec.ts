import { Db, MongoClient, ObjectId } from 'mongodb';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { LedgerService } from '../ledger/ledger.service';
import { CUSTOMERS_COLLECTION } from './documents/customer.document';
import { CustomersService } from './customers.service';

describe('CustomersService fatura alanlari', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: CustomersService;
  const organizationId = new ObjectId();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    const database = fakeDatabase(client, db);
    service = new CustomersService(database, new LedgerService(database));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  it('yeni alanlari kaydeder ve doner', async () => {
    const doc = await service.create({
      organizationId,
      name: 'Yapı A.Ş.',
      type: 'musteri',
      currency: 'TRY',
      phone: '',
      city: 'Ankara',
      address: 'Ostim',
      taxNumber: '1111111111',
      taxOffice: 'Ostim',
      district: 'Yenimahalle',
      email: 'muhasebe@yapi.test',
      paymentTermDays: 30,
      note: null,
    });

    const response = service.toResponse(doc);
    expect(response.taxOffice).toBe('Ostim');
    expect(response.district).toBe('Yenimahalle');
    expect(response.email).toBe('muhasebe@yapi.test');
    expect(response.paymentTermDays).toBe(30);

    const updated = await service.update(organizationId, doc._id, {
      paymentTermDays: null,
    });
    expect(service.toResponse(updated).paymentTermDays).toBeNull();
  });

  it('eski kayitta bos deger doner', async () => {
    const _id = new ObjectId();
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id,
      organizationId,
      code: 'CR-9999',
      name: 'Eski',
      type: 'musteri',
      phone: '',
      city: '',
      taxNumber: '',
      balance: 0,
      note: null,
      transactions: [],
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = service.toResponse(
      await service.findById(organizationId, _id),
    );
    expect(response.taxOffice).toBe('');
    expect(response.paymentTermDays).toBeNull();
  });
});
