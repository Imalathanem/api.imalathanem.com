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
      [
        'byStep',
        'critical',
        'criticalStock',
        'emptyStock',
        'overdueWorkOrders',
        'upcoming',
        'weekly',
      ].sort(),
    );
    expect(result.critical[0]).not.toHaveProperty('unitPrice');
  });

  it('yaklasan terminleri gecikenler once gelecek sekilde listeler', async () => {
    const result = await service.getOperations(organizationId);

    // Gecikmis 2 acik is + yarin dolacak 1 is; terminsiz, tamamlanan ve
    // silinen dahil degil.
    expect(result.upcoming).toHaveLength(3);
    const dates = result.upcoming.map((row) => row.dueDate);
    expect([...dates].sort()).toEqual(dates);
  });

  it('kritik stok listesini en azdan baslatir', async () => {
    const result = await service.getOperations(organizationId);

    expect(result.critical.map((row) => row.code)).toEqual(['S2', 'S1']);
  });
});

describe('ReportsService dashboard dagilimlari', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: ReportsService;
  const organizationId = new ObjectId();
  const day = 24 * 60 * 60 * 1000;

  const steps = (done: number) =>
    ['olcu', 'teklif', 'imalat'].map((key, index) => ({
      key,
      status: index < done ? 'tamamlandi' : 'bekliyor',
    }));

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    service = new ReportsService({
      getCatalogDb: () => db,
    } as unknown as DatabaseService);

    const base = { organizationId, deletedAt: null, dueDate: null };
    await db.collection('work_orders').insertMany([
      { ...base, status: 'bekliyor', steps: steps(0), createdAt: new Date() },
      { ...base, status: 'bekliyor', steps: steps(1), createdAt: new Date() },
      { ...base, status: 'uretimde', steps: steps(2), createdAt: new Date() },
      { ...base, status: 'uretimde', steps: steps(2), createdAt: new Date() },
      // Eski kayit: adim yok, dagilima girmez.
      { ...base, status: 'bekliyor', createdAt: new Date() },
      // Tamamlanan is dagilima girmez ama haftalik akista sayilir.
      {
        ...base,
        status: 'tamamlandi',
        steps: steps(3),
        createdAt: new Date(Date.now() - 100 * day),
        updatedAt: new Date(),
      },
    ]);
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  it('acik isleri bekledikleri adima gore sayar', async () => {
    const result = await service.getOperations(organizationId);
    const count = (key: string) =>
      result.byStep.find((row) => row.key === key)?.count;

    expect(count('olcu')).toBe(1);
    expect(count('teklif')).toBe(1);
    expect(count('imalat')).toBe(2);
    expect(count('montaj')).toBe(0);
  });

  it('haftalik akisi 8 hafta olarak doner, bu hafta son sirada', async () => {
    const result = await service.getOperations(organizationId);

    expect(result.weekly).toHaveLength(8);
    const current = result.weekly[result.weekly.length - 1];
    expect(current.created).toBe(5);
    expect(current.completed).toBe(1);
    expect(result.weekly.slice(0, -1).every((week) => week.created === 0)).toBe(
      true,
    );
  });
});
