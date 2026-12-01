import { Db, MongoClient, ObjectId } from 'mongodb';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { LEDGER_ENTRIES_COLLECTION } from '../ledger/documents/ledger-entry.document';
import { LedgerService } from '../ledger/ledger.service';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import {
  COUNTERS_COLLECTION,
  INVOICES_COLLECTION,
} from './documents/invoice.document';
import { testLine } from './test-fixtures';
import { InvoicesService } from './invoices.service';
import { SaveInvoiceInput } from './types/invoice.types';

describe('InvoicesService kesme ve iptal', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: InvoicesService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();

  const input = (
    overrides: Partial<SaveInvoiceInput> = {},
  ): SaveInvoiceInput => ({
    organizationId,
    direction: 'satis',
    type: 'SATIS',
    customerId,
    issueDate: new Date('2026-10-01'),
    dueDate: null,
    currency: 'TRY',
    exchangeRate: null,
    lines: [testLine()],
    discountTotal: 0,
    workOrderId: null,
    refInvoiceId: null,
    note: null,
    actorName: 'Patron',
    ...overrides,
  });

  const balance = async () =>
    (await db.collection(CUSTOMERS_COLLECTION).findOne({ _id: customerId }))
      ?.balance as number;

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .createIndex({ organizationId: 1, id: 1 }, { unique: true });
    await db
      .collection(COUNTERS_COLLECTION)
      .createIndex({ organizationId: 1, key: 1 }, { unique: true });
    const database = fakeDatabase(client, db);
    service = new InvoicesService(database, new LedgerService(database));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    for (const name of [
      INVOICES_COLLECTION,
      CUSTOMERS_COLLECTION,
      LEDGER_ENTRIES_COLLECTION,
      COUNTERS_COLLECTION,
      'organizations',
    ]) {
      await db.collection(name).deleteMany({});
    }
    await db.collection('organizations').insertOne({
      _id: organizationId,
      name: 'Usta Metal',
      billing: {
        legalName: 'Usta Metal Ltd.',
        taxNumber: '1234567890',
        taxOffice: 'İkitelli',
        address: 'Demirciler Sitesi',
        district: '',
        city: 'İstanbul',
        phone: '',
        email: '',
        iban: null,
        invoiceSeries: 'UST',
      },
    });
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Yapı A.Ş.',
      type: 'musteri',
      currency: 'TRY',
      taxNumber: '1111111111',
      balance: 0,
      deletedAt: null,
    });
  });

  it('keser: numara alir, deftere TL yazar, cari bilgisini dondurur', async () => {
    const draft = await service.createDraft(input());
    const issued = await service.issue(organizationId, draft._id, 'Patron');

    expect(issued.status).toBe('kesildi');
    expect(issued.number).toBe('UST2026000000001');
    expect(issued.issuedAt).toBeInstanceOf(Date);
    expect(await balance()).toBe(3600);

    const entry = await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .findOne({ id: issued.ledgerEntryId });
    expect(entry?.type).toBe('fatura');
    expect(entry?.source).toBe('invoice');
    expect(entry?.invoiceId).toEqual(draft._id);

    await db
      .collection(CUSTOMERS_COLLECTION)
      .updateOne({ _id: customerId }, { $set: { name: 'Yeni Ad' } });
    const again = await service.findById(organizationId, draft._id);
    expect(again.party.name).toBe('Yapı A.Ş.');
  });

  it('numaralar ardisik', async () => {
    const a = await service.createDraft(input());
    const b = await service.createDraft(input());
    await service.issue(organizationId, a._id, 'Patron');
    const second = await service.issue(organizationId, b._id, 'Patron');
    expect(second.number).toBe('UST2026000000002');
  });

  it('alis faturasi bakiyeyi eksiye ceker', async () => {
    const draft = await service.createDraft(input({ direction: 'alis' }));
    await service.issue(organizationId, draft._id, 'Patron');
    expect(await balance()).toBe(-3600);
  });

  it('firma fatura bilgisi eksikse kesmez', async () => {
    await db
      .collection('organizations')
      .updateOne({ _id: organizationId }, { $set: { billing: null } });
    const draft = await service.createDraft(input());

    await expect(
      service.issue(organizationId, draft._id, 'Patron'),
    ).rejects.toThrow(
      'Fatura kesmek için önce Ayarlar > Fatura bilgileri bölümünü doldurun',
    );
  });

  it('kesilmis faturayi tekrar kesmez', async () => {
    const draft = await service.createDraft(input());
    await service.issue(organizationId, draft._id, 'Patron');
    await expect(
      service.issue(organizationId, draft._id, 'Patron'),
    ).rejects.toThrow('Yalnızca taslak fatura kesilebilir');
    expect(await balance()).toBe(3600);
  });

  it('iade: giden iade alis faturasina baglanir, bakiyeyi arttirir', async () => {
    const purchase = await service.createDraft(input({ direction: 'alis' }));
    await service.issue(organizationId, purchase._id, 'Patron');

    const ret = await service.createDraft(
      input({ type: 'IADE', refInvoiceId: purchase._id }),
    );
    await service.issue(organizationId, ret._id, 'Patron');
    expect(await balance()).toBe(0);
  });

  it('iade: ayni yondeki faturaya baglanamaz', async () => {
    const sale = await service.createDraft(input());
    await service.issue(organizationId, sale._id, 'Patron');
    const ret = await service.createDraft(
      input({ type: 'IADE', refInvoiceId: sale._id }),
    );

    await expect(
      service.issue(organizationId, ret._id, 'Patron'),
    ).rejects.toThrow(
      'İade faturası, aynı carinin kesilmiş karşı yön faturasına bağlanmalı',
    );
  });

  it('iptal: ters kayit, durum iptal', async () => {
    const draft = await service.createDraft(input());
    await service.issue(organizationId, draft._id, 'Patron');
    const cancelled = await service.cancel(organizationId, draft._id, 'Patron');

    expect(cancelled.status).toBe('iptal');
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
    expect(await balance()).toBe(0);
  });

  it('tahsilati olan faturayi iptal etmez', async () => {
    const draft = await service.createDraft(input());
    await service.issue(organizationId, draft._id, 'Patron');
    await db
      .collection(INVOICES_COLLECTION)
      .updateOne({ _id: draft._id }, { $set: { paidAmount: 1000 } });

    await expect(
      service.cancel(organizationId, draft._id, 'Patron'),
    ).rejects.toThrow(
      'Bu faturaya bağlı tahsilat/ödeme var. Önce onları iptal edin.',
    );
  });
});
