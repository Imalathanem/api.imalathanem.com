import { Db, MongoClient, ObjectId } from 'mongodb';
import { normalizeOlcuLine } from '../common/work-order/olcu-line.utils';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { LedgerService } from '../ledger/ledger.service';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { WorkOrderQuoteDocument } from '../work-orders/types/work-order.types';
import { INVOICES_COLLECTION } from './documents/invoice.document';
import { InvoicesService } from './invoices.service';

const quote = (
  overrides: Partial<WorkOrderQuoteDocument> = {},
): WorkOrderQuoteDocument => ({
  id: 'tk-1',
  no: 1,
  title: 'Bahçe kapısı',
  amount: 15000.6,
  subtotal: 12500.5,
  discount: 0,
  vatRate: 20,
  vatAmount: 2500.1,
  validUntil: null,
  note: null,
  status: 'onaylandi',
  createdAt: new Date(),
  createdBy: 'Patron',
  decidedAt: new Date(),
  decidedBy: 'Patron',
  ...overrides,
});

describe('InvoicesService teklif taslagi', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: InvoicesService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();
  const workOrderId = new ObjectId();

  const sync = (
    overrides: Partial<Parameters<InvoicesService['syncQuoteDraft']>[0]> = {},
  ) =>
    service.syncQuoteDraft({
      organizationId,
      customerId,
      workOrderId,
      workOrderCode: 'İE-2026-0007',
      approvedQuote: quote(),
      actorName: 'Patron',
      ...overrides,
    });

  const drafts = () =>
    db
      .collection(INVOICES_COLLECTION)
      .find({ workOrderId, deletedAt: null })
      .toArray();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    const database = fakeDatabase(client, db);
    service = new InvoicesService(database, new LedgerService(database));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(INVOICES_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Ahmet Bey',
      type: 'musteri',
      currency: 'TRY',
      balance: 0,
      deletedAt: null,
    });
  });

  it('kalemsiz teklif: tek kalem, KDV haric ara toplam, teklifin KDV orani', async () => {
    expect(await sync()).toBe('created');
    const [draft] = await drafts();

    expect(draft.status).toBe('taslak');
    expect(draft.quoteId).toBe('tk-1');
    expect(draft.lines).toHaveLength(1);
    expect(draft.lines[0]).toMatchObject({
      description: 'İE-2026-0007 — Bahçe kapısı',
      quantity: 1,
      unit: 'C62',
      unitPrice: 1250050,
      vatRate: 20,
    });
    expect(draft.totals.payable).toBe(1500060);
  });

  it('kalemli teklif: kalemler, birim eslemesi, iskontolar teklifle ayni matrah', async () => {
    const lines = [
      normalizeOlcuLine({
        productName: 'Mermer tezgah',
        unit: 'metrekare',
        width: 0.6,
        length: 3,
        unitPrice: 4000,
        discountType: 'yuzde',
        discountValue: 10,
      }),
      normalizeOlcuLine({
        productName: 'Eviye kesimi',
        unit: 'adet',
        quantity: 2,
        unitPrice: 500,
      }),
    ];
    // 0.6*3*4000 = 7200 - %10 = 6480; + 1000 = 7480; genel iskonto 480 -> 7000
    expect(
      await sync({
        approvedQuote: quote({
          lines,
          subtotal: 7480,
          discount: 480,
          vatRate: 10,
          vatAmount: 700,
          amount: 7700,
        }),
      }),
    ).toBe('created');
    const [draft] = await drafts();

    expect(draft.lines.map((l: { unit: string }) => l.unit)).toEqual([
      'MTK',
      'C62',
    ]);
    expect(draft.lines[0].quantity).toBe(1.8);
    expect(draft.discountTotal).toBe(72000 + 48000);
    expect(draft.totals.taxBase).toBe(700000);
    // KDV fatura satirinda yuvarlanir (GIB); teklif toplamda yuvarlar.
    // Fark en fazla satir basina 1 kurus.
    expect(Math.abs(draft.totals.vat - 70000)).toBeLessThanOrEqual(2);
    expect(Math.abs(draft.totals.payable - 770000)).toBeLessThanOrEqual(2);
  });

  it('ondalikli m2 miktari kayipsiz ve DTO sinirinda', async () => {
    const line = normalizeOlcuLine({
      productName: 'Mermer eşik',
      unit: 'metrekare',
      width: 0.65,
      length: 2.35,
      unitPrice: 1000,
    });
    await sync({
      approvedQuote: quote({
        lines: [line],
        subtotal: line.lineTotal,
        vatRate: 20,
        amount: line.lineTotal * 1.2,
      }),
    });
    const [draft] = await drafts();
    expect(draft.lines[0].quantity).toBe(1.5275);
    expect(draft.totals.taxBase).toBe(Math.round(line.lineTotal * 100));
  });

  it('teklif degisince ayni taslagi gunceller', async () => {
    await sync();
    expect(
      await sync({
        approvedQuote: quote({ id: 'tk-2', subtotal: 9000, amount: 10800 }),
      }),
    ).toBe('updated');
    const list = await drafts();
    expect(list).toHaveLength(1);
    expect(list[0].quoteId).toBe('tk-2');
    expect(list[0].lines[0].unitPrice).toBe(900000);
  });

  it('onay geri alininca taslagi siler', async () => {
    await sync();
    expect(await sync({ approvedQuote: null })).toBe('removed');
    expect(await drafts()).toHaveLength(0);
  });

  it('kesilmis faturaya dokunmaz', async () => {
    await sync();
    await db
      .collection(INVOICES_COLLECTION)
      .updateOne({ workOrderId }, { $set: { status: 'kesildi' } });

    expect(await sync({ approvedQuote: null })).toBe('skipped');
    expect(await sync({ approvedQuote: quote({ id: 'tk-3' }) })).toBe(
      'skipped',
    );
  });

  it('cari yoksa atlar', async () => {
    expect(await sync({ customerId: null })).toBe('skipped');
  });

  it('doviz caride taslak olusturmaz', async () => {
    await db
      .collection(CUSTOMERS_COLLECTION)
      .updateOne({ _id: customerId }, { $set: { currency: 'EUR' } });
    expect(await sync()).toBe('skipped');
    expect(await drafts()).toHaveLength(0);
  });
});
