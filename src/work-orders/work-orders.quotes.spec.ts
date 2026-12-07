import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { Db, MongoClient, ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { WORK_ORDERS_COLLECTION } from './documents/work-order.document';
import { WorkOrdersService } from './work-orders.service';
import { WorkOrderDocument } from './types/work-order.types';

/**
 * Teklif onayi tek bir aggregation pipeline icinde yapiliyor. Bu testler o
 * pipeline'i gercek bir MongoDB'ye karsi calistirir — "ayni anda iki onayli
 * teklif" ve "approvedQuoteId dizi ile celisiyor" durumlarinin olusamayacagini
 * elle degil, calistirarak dogrular.
 */
describe('WorkOrdersService teklifler', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: WorkOrdersService;

  const organizationId = new ObjectId();
  let workOrderId: ObjectId;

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

    workOrderId = new ObjectId();
    const now = new Date();
    const doc: WorkOrderDocument = {
      _id: workOrderId,
      organizationId,
      code: 'İE-2026-0001',
      title: 'Test işi',
      customerId: null,
      customerName: 'Test Mobilya',
      productId: null,
      productName: 'MDF Panel',
      quantity: 10,
      unit: 'metrekare',
      status: 'bekliyor',
      progress: 0,
      dueDate: now,
      assigneeName: null,
      note: null,
      steps: [],
      quotes: [],
      approvedQuoteId: null,
      approvedAmount: null,
      activity: [],
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await db
      .collection<WorkOrderDocument>(WORK_ORDERS_COLLECTION)
      .insertOne(doc);
  });

  const addQuote = (amount: number, title = '') =>
    service.addQuote(organizationId, workOrderId, {
      title,
      amount,
      validUntil: null,
      note: null,
      actorName: 'Burak',
    });

  it('kalemli teklifin ara toplam, iskonto ve KDV alanlarini saklar', async () => {
    const doc = await service.addQuote(organizationId, workOrderId, {
      title: 'Mutfak',
      lines: [
        {
          productId: null,
          productName: 'MDF',
          unit: 'metrekare',
          width: 2,
          length: 1,
          quantity: null,
          unitPrice: 500,
          lineTotal: 1000,
        },
      ],
      subtotal: 1000,
      discount: 100,
      vatRate: 20,
      vatAmount: 180,
      amount: 1080,
      validUntil: null,
      note: null,
      actorName: 'Burak',
    });

    const response = service.toResponse(doc).quotes[0];
    expect(response.lines).toHaveLength(1);
    expect(response).toMatchObject({
      subtotal: 1000,
      discount: 100,
      vatRate: 20,
      vatAmount: 180,
      amount: 1080,
    });
  });

  it('eski tek tutarli teklif varsayilan alanlarla doner', async () => {
    const doc = await addQuote(750);

    expect(service.toResponse(doc).quotes[0]).toMatchObject({
      lines: [],
      subtotal: 750,
      discount: 0,
      vatRate: 0,
      vatAmount: 0,
      amount: 750,
    });
  });

  it('teklif numaralarini sirayla uretir', async () => {
    await addQuote(1000);
    await addQuote(1200);
    const doc = await addQuote(900);

    expect(doc.quotes.map((quote) => quote.no)).toEqual([1, 2, 3]);
    expect(doc.quotes.every((quote) => quote.status === 'beklemede')).toBe(
      true,
    );
    expect(doc.approvedQuoteId).toBeNull();
  });

  it('onaylanan teklifi ozet alanlara yansitir', async () => {
    await addQuote(1000);
    const withQuotes = await addQuote(1200);
    const first = withQuotes.quotes[0]!;

    const decided = await service.decideQuote(
      organizationId,
      workOrderId,
      first.id,
      'onaylandi',
      'Burak',
    );

    expect(decided.approvedQuoteId).toBe(first.id);
    expect(decided.approvedAmount).toBe(1000);
    expect(decided.quotes[0]?.status).toBe('onaylandi');
    expect(decided.quotes[0]?.decidedBy).toBe('Burak');
  });

  it('ikinci teklif onaylaninca oncekini beklemeye alir', async () => {
    await addQuote(1000);
    const withQuotes = await addQuote(1200);
    const [first, second] = withQuotes.quotes;

    await service.decideQuote(
      organizationId,
      workOrderId,
      first!.id,
      'onaylandi',
      'Burak',
    );
    const decided = await service.decideQuote(
      organizationId,
      workOrderId,
      second!.id,
      'onaylandi',
      'Burak',
    );

    // Ayni anda tek onayli teklif olabilir; eskisi reddedilmis sayilmaz.
    expect(
      decided.quotes.filter((quote) => quote.status === 'onaylandi'),
    ).toHaveLength(1);
    expect(decided.quotes[0]?.status).toBe('beklemede');
    expect(decided.quotes[0]?.decidedBy).toBeNull();
    expect(decided.approvedQuoteId).toBe(second!.id);
    expect(decided.approvedAmount).toBe(1200);
  });

  it('onayli teklif silinince ozet alanlar bosalir', async () => {
    const withQuote = await addQuote(1000);
    const quote = withQuote.quotes[0]!;

    await service.decideQuote(
      organizationId,
      workOrderId,
      quote.id,
      'onaylandi',
      'Burak',
    );
    const deleted = await service.deleteQuote(
      organizationId,
      workOrderId,
      quote.id,
      'Burak',
    );

    expect(deleted.quotes).toHaveLength(0);
    expect(deleted.approvedQuoteId).toBeNull();
    expect(deleted.approvedAmount).toBeNull();
    expect(deleted.activity[0]?.message).toContain('silindi');
  });

  it('bekleyen teklifi siler', async () => {
    const withQuote = await addQuote(1000);
    const quote = withQuote.quotes[0]!;

    const deleted = await service.deleteQuote(
      organizationId,
      workOrderId,
      quote.id,
      'Burak',
    );

    expect(deleted.quotes).toHaveLength(0);
  });

  it('teklif hareketi is emri akisina dusulur', async () => {
    const doc = await addQuote(1500, 'Revize');

    expect(doc.activity[0]?.type).toBe('quote');
    expect(doc.activity[0]?.message).toContain('Teklif #1');
  });

  it('baska organizasyonun is emrine teklif eklenemez', async () => {
    await expect(
      service.addQuote(new ObjectId(), workOrderId, {
        title: '',
        amount: 100,
        validUntil: null,
        note: null,
        actorName: 'Baskasi',
      }),
    ).rejects.toThrow('İş emri bulunamadı');
  });
});
