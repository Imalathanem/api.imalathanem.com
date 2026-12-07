import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { Db, MongoClient, ObjectId } from 'mongodb';
import {
  normalizeProcessSteps,
  ProcessStep,
} from '../common/process/process.constants';
import { DatabaseService } from '../database/database.service';
import { WORK_ORDERS_COLLECTION } from './documents/work-order.document';
import { WorkOrdersService } from './work-orders.service';

/**
 * Adim akisi: sira artik kullanicinin belirledigi siradir ve bir adim,
 * kendinden oncekiler kaydedilmeden kaydedilemez. Kural sunucuda zorlanir —
 * istemcideki buton kilidi tek basina yeterli degil.
 */
describe('WorkOrdersService adimlar', () => {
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

  const createWith = (processSteps: ProcessStep[]) =>
    service.create({
      organizationId,
      title: '',
      customerId: null,
      customerName: 'Test Mobilya',
      productId: null,
      productName: '',
      quantity: null,
      unit: null,
      dueDate: null,
      assigneeName: null,
      note: null,
      processSteps,
      actorName: 'Burak',
    });

  const olcuData = () => ({
    measuredAt: new Date('2026-03-01'),
    dimensions: '120x80',
    lines: [],
    totalAmount: 0,
    notes: null,
  });

  it('normalizeProcessSteps girdi sirasini korur', () => {
    expect(normalizeProcessSteps(['montaj', 'olcu'])).toEqual([
      'montaj',
      'olcu',
    ]);
    expect(normalizeProcessSteps(['imalat', 'olcu', 'imalat'])).toEqual([
      'imalat',
      'olcu',
    ]);
  });

  it('acilista organizasyonun adim sirasini kopyalar', async () => {
    const doc = await createWith(['montaj', 'olcu', 'imalat']);

    expect(doc.steps.map((step) => step.key)).toEqual([
      'montaj',
      'olcu',
      'imalat',
    ]);
    expect(doc.steps.map((step) => step.order)).toEqual([0, 1, 2]);
    expect(doc.steps.every((step) => step.status === 'bekliyor')).toBe(true);
    expect(doc.steps.every((step) => step.data === null)).toBe(true);
  });

  it('onceki adim kaydedilmeden sonrakini kaydetmez', async () => {
    const doc = await createWith(['olcu', 'imalat', 'montaj']);

    await expect(
      service.saveStep(organizationId, doc._id, {
        key: 'montaj',
        data: {
          assignees: [],
          assigneeId: null,
          assigneeName: null,
          notes: null,
        },
        actorName: 'Burak',
      }),
    ).rejects.toThrow('Önce Ölçü adımını kaydedin');
  });

  it('sirayla kaydeder ve son adimda is emrini kapatir', async () => {
    const doc = await createWith(['olcu', 'imalat']);

    const afterFirst = await service.saveStep(organizationId, doc._id, {
      key: 'olcu',
      data: olcuData(),
      actorName: 'Burak',
    });

    expect(afterFirst.steps[0].status).toBe('tamamlandi');
    expect(afterFirst.steps[0].savedBy).toBe('Burak');
    expect(afterFirst.status).toBe('bekliyor');
    expect(afterFirst.progress).toBe(50);

    const afterLast = await service.saveStep(organizationId, doc._id, {
      key: 'imalat',
      data: {},
      fields: { quantity: 5, unit: 'adet', productName: 'MDF Panel' },
      actorName: 'Burak',
    });

    expect(afterLast.status).toBe('tamamlandi');
    expect(afterLast.progress).toBe(100);
    expect(afterLast.quantity).toBe(5);
    expect(afterLast.productName).toBe('MDF Panel');
  });

  it('teslimat adimi olmayan surecte durumu geriye cekmez', async () => {
    const doc = await createWith(['imalat', 'montaj', 'olcu']);

    const afterImalat = await service.saveStep(organizationId, doc._id, {
      key: 'imalat',
      data: {},
      fields: { quantity: 2, unit: 'adet', productName: 'Kapak' },
      actorName: 'Burak',
    });
    expect(afterImalat.status).toBe('uretimde');

    const afterMontaj = await service.saveStep(organizationId, doc._id, {
      key: 'montaj',
      data: {
        assignees: [],
        assigneeId: null,
        assigneeName: null,
        notes: null,
      },
      actorName: 'Burak',
    });
    expect(afterMontaj.status).toBe('sevkiyatta');

    // Son adim olcu: durum geri gitmez, is emri kapanir.
    const afterOlcu = await service.saveStep(organizationId, doc._id, {
      key: 'olcu',
      data: olcuData(),
      actorName: 'Burak',
    });
    expect(afterOlcu.status).toBe('tamamlandi');
    expect(afterOlcu.progress).toBe(100);
  });

  it('olcu kaydi teklif olusturmaz', async () => {
    const doc = await createWith(['olcu', 'teklif', 'imalat']);

    const updated = await service.saveStep(organizationId, doc._id, {
      key: 'olcu',
      data: { ...olcuData(), totalAmount: 3750 },
      actorName: 'Burak',
    });

    expect(updated.quotes ?? []).toHaveLength(0);
  });

  it('teklif onaylaninca sirasi gelen teklif adimi tamamlanir', async () => {
    const doc = await createWith(['olcu', 'teklif', 'imalat']);
    await service.saveStep(organizationId, doc._id, {
      key: 'olcu',
      data: olcuData(),
      actorName: 'Burak',
    });
    const withQuote = await service.addQuote(organizationId, doc._id, {
      title: '',
      amount: 1200,
      validUntil: null,
      note: null,
      actorName: 'Burak',
    });

    const updated = await service.decideQuote(
      organizationId,
      doc._id,
      withQuote.quotes![0].id,
      'onaylandi',
      'Burak',
    );

    expect(updated.steps?.map((step) => step.status)).toEqual([
      'tamamlandi',
      'tamamlandi',
      'bekliyor',
    ]);
  });

  it('onceki adim bitmeden onaylanan teklif adimi tamamlamaz', async () => {
    const doc = await createWith(['olcu', 'teklif']);
    const withQuote = await service.addQuote(organizationId, doc._id, {
      title: '',
      amount: 1200,
      validUntil: null,
      note: null,
      actorName: 'Burak',
    });

    const updated = await service.decideQuote(
      organizationId,
      doc._id,
      withQuote.quotes![0].id,
      'onaylandi',
      'Burak',
    );

    expect(updated.approvedAmount).toBe(1200);
    expect(updated.steps?.map((step) => step.status)).toEqual([
      'bekliyor',
      'bekliyor',
    ]);
  });

  it('onayli teklif yokken teklif adimini kaydetmez', async () => {
    const doc = await createWith(['teklif', 'imalat']);

    await expect(
      service.saveStep(organizationId, doc._id, {
        key: 'teklif',
        data: {},
        actorName: 'Burak',
      }),
    ).rejects.toThrow('Önce bir teklifi onaylayın');
  });

  it('is emrinde tanimli olmayan adimi reddeder', async () => {
    const doc = await createWith(['olcu']);

    await expect(
      service.saveStep(organizationId, doc._id, {
        key: 'montaj',
        data: {
          assignees: [],
          assigneeId: null,
          assigneeName: null,
          notes: null,
        },
        actorName: 'Burak',
      }),
    ).rejects.toThrow('Adım bu iş emrinde tanımlı değil');
  });

  it('adim tasimayan eski kayitta durum ilerletme calismaya devam eder', async () => {
    const doc = await createWith([]);
    await db
      .collection(WORK_ORDERS_COLLECTION)
      .updateOne({ _id: doc._id }, { $unset: { steps: '' } });

    const advanced = await service.updateStatus(
      organizationId,
      doc._id,
      'uretimde',
      'Burak',
    );

    expect(advanced.status).toBe('uretimde');
    expect(service.toResponse(advanced).steps).toEqual([]);
  });
});
