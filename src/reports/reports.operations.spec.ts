import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { Db, MongoClient, ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { ReportsService } from './reports.service';

/**
 * Sahadaki ekip (usta, sofor) icin operasyon ozeti: geciken is ve biten
 * malzeme. Mali veri (ciro, alacak) icermez; bu yuzden her role acik.
 */
describe('ReportsService operasyon ozeti', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: ReportsService;
  const organizationId = new ObjectId();
  const day = 24 * 60 * 60 * 1000;

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    service = new ReportsService({
      getCatalogDb: () => db,
    } as unknown as DatabaseService);

    const old = new Date(Date.now() - 400 * day);
    await db.collection('work_orders').insertMany([
      // Cok once acilmis ama hala gecikmede: tarih araligina takilmamali.
      {
        organizationId,
        deletedAt: null,
        status: 'bekliyor',
        dueDate: new Date(Date.now() - day),
        createdAt: old,
      },
      {
        organizationId,
        deletedAt: null,
        status: 'uretimde',
        dueDate: new Date(Date.now() - 2 * day),
        createdAt: new Date(),
      },
      {
        organizationId,
        deletedAt: null,
        status: 'tamamlandi',
        dueDate: new Date(Date.now() - day),
        createdAt: new Date(),
      },
      {
        organizationId,
        deletedAt: null,
        status: 'bekliyor',
        dueDate: new Date(Date.now() + day),
        createdAt: new Date(),
      },
      {
        organizationId,
        deletedAt: null,
        status: 'bekliyor',
        dueDate: null,
        createdAt: new Date(),
      },
      {
        organizationId,
        deletedAt: new Date(),
        status: 'bekliyor',
        dueDate: new Date(Date.now() - day),
        createdAt: new Date(),
      },
      {
        organizationId: new ObjectId(),
        deletedAt: null,
        status: 'bekliyor',
        dueDate: new Date(Date.now() - day),
        createdAt: new Date(),
      },
    ]);
    await db.collection('stock_items').insertMany([
      {
        organizationId,
        deletedAt: null,
        code: 'S1',
        name: 'Vida',
        quantity: 2,
        minLevel: 10,
        unit: 'adet',
      },
      {
        organizationId,
        deletedAt: null,
        code: 'S2',
        name: 'Profil',
        quantity: 0,
        minLevel: 5,
        unit: 'metre',
      },
      {
        organizationId,
        deletedAt: null,
        code: 'S3',
        name: 'Cam',
        quantity: 50,
        minLevel: 5,
        unit: 'metrekare',
      },
    ]);
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  it('geciken acik isleri tarih araligindan bagimsiz sayar', async () => {
    const result = await service.getOperations(organizationId);

    expect(result.overdueWorkOrders).toBe(2);
  });

  it('kritik ve biten stogu sayar', async () => {
    const result = await service.getOperations(organizationId);

    expect(result.criticalStock).toBe(1);
    expect(result.emptyStock).toBe(1);
  });

  it('mali alan icermez', async () => {
    const result = await service.getOperations(organizationId);

    expect(Object.keys(result).sort()).toEqual(
      ['criticalStock', 'emptyStock', 'overdueWorkOrders'].sort(),
    );
  });
});
