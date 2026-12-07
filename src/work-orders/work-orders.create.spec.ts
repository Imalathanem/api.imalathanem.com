import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { Db, MongoClient, ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { WORK_ORDERS_COLLECTION } from './documents/work-order.document';
import { WorkOrdersService } from './work-orders.service';

/**
 * Is emri artik yalnizca musteri ile acilabilir: urun, termin, miktar ve
 * birim sonraki adimlarda girilir. Bu testler bos terminin kaydi bozmadigini
 * ve termin siralamasinda listenin basina yigilmadigini gercek bir MongoDB'ye
 * karsi dogrular.
 */
describe('WorkOrdersService acilis', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: WorkOrdersService;

  const organizationId = new ObjectId();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());

    service = new WorkOrdersService(
      {
        getCatalogDb: () => db,
      } as unknown as DatabaseService,
      {
        syncQuoteDraft: jest.fn().mockResolvedValue('skipped'),
      } as unknown as import('../invoices/invoices.service').InvoicesService,
    );
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(WORK_ORDERS_COLLECTION).deleteMany({});
  });

  const createBare = (
    customerName: string,
    dueDate: Date | null = null,
    title = '',
  ) =>
    service.create({
      organizationId,
      title,
      customerId: null,
      customerName,
      productId: null,
      productName: '',
      quantity: null,
      unit: null,
      dueDate,
      assigneeName: null,
      note: null,
      processSteps: [],
      actorName: 'Burak',
    });

  it('yalnizca musteri ile is emri acar', async () => {
    const doc = await createBare('Test Mobilya');

    expect(doc.customerName).toBe('Test Mobilya');
    expect(doc.productName).toBe('');
    expect(doc.dueDate).toBeNull();
    expect(doc.quantity).toBeNull();
    expect(doc.unit).toBeNull();
    expect(doc.status).toBe('bekliyor');

    const response = service.toResponse(doc);
    expect(response.dueDate).toBeNull();
    expect(response.productName).toBe('');
  });

  it('basligi kirparak saklar ve yanitla birlikte dondurur', async () => {
    const doc = await createBare('Test Mobilya', null, '  Mutfak dolabi  ');

    expect(doc.title).toBe('Mutfak dolabi');
    expect(service.toResponse(doc).title).toBe('Mutfak dolabi');
  });

  it('baslik alani olmayan eski kayitta yanit bos string dondurur', async () => {
    const doc = await createBare('Eski Kayit');
    await db
      .collection(WORK_ORDERS_COLLECTION)
      .updateOne({ _id: doc._id }, { $unset: { title: '' } });

    const stored = await service.findById(organizationId, doc._id);
    expect(service.toResponse(stored).title).toBe('');
  });

  it('baslik uzerinden arama yapar', async () => {
    await createBare('Test Mobilya', null, 'Mutfak dolabi montaji');
    await createBare('Baska Musteri', null, 'Vitrin imalati');

    const { docs, total } = await service.list(organizationId, {
      search: 'mutfak',
    });

    expect(total).toBe(1);
    expect(docs[0]?.title).toBe('Mutfak dolabi montaji');
  });

  it('termin siralamasinda terminsiz kayitlari sona atar', async () => {
    const late = await createBare('Geç', new Date('2026-12-01'));
    const early = await createBare('Erken', new Date('2026-01-01'));
    const none = await createBare('Terminsiz');

    const { docs, total } = await service.list(organizationId, {
      sort: 'termin',
    });

    expect(total).toBe(3);
    expect(docs.map((doc) => doc._id.toHexString())).toEqual([
      early._id.toHexString(),
      late._id.toHexString(),
      none._id.toHexString(),
    ]);
  });
});
