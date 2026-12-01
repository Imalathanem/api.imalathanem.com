import { Db, MongoClient, ObjectId } from 'mongodb';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { LedgerService } from '../ledger/ledger.service';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { INVOICES_COLLECTION } from './documents/invoice.document';
import { InvoicesService } from './invoices.service';
import { testLine } from './test-fixtures';
import { SaveInvoiceInput } from './types/invoice.types';

describe('InvoicesService taslaklar', () => {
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
      name: 'Yapı A.Ş.',
      type: 'musteri',
      currency: 'TRY',
      taxNumber: '1111111111',
      taxOffice: 'Ostim',
      address: 'Ostim OSB',
      district: 'Yenimahalle',
      city: 'Ankara',
      email: '',
      paymentTermDays: 30,
      balance: 0,
      deletedAt: null,
    });
  });

  it('taslagi sunucu toplamlariyla olusturur', async () => {
    const doc = await service.createDraft(input());

    expect(doc.status).toBe('taslak');
    expect(doc.number).toBeNull();
    expect(doc.totals.taxBase).toBe(300000);
    expect(doc.totals.vat).toBe(60000);
    expect(doc.totals.payable).toBe(360000);
    expect(doc.party.name).toBe('Yapı A.Ş.');
    expect(doc.lines[0].amounts.net).toBe(300000);
    expect(doc.paidAmount).toBe(0);
  });

  it('vade verilmezse cari varsayilan vadesinden doldurur', async () => {
    const doc = await service.createDraft(input());
    expect(doc.dueDate?.toISOString().slice(0, 10)).toBe('2026-10-31');
  });

  it('tur kurali ihlalinde Turkce hata', async () => {
    await expect(
      service.createDraft(input({ type: 'TEVKIFAT' })),
    ).rejects.toThrow(
      'Tevkifatlı faturada en az bir kalemde tevkifat kodu olmalı',
    );
  });

  it('bilinmeyen tevkifat kodunu reddeder', async () => {
    await expect(
      service.createDraft(
        input({
          type: 'TEVKIFAT',
          lines: [testLine({ withholdingCode: '999', withholdingRate: 5 })],
        }),
      ),
    ).rejects.toThrow('Geçersiz tevkifat kodu: 999');
  });

  it('cari para birimiyle uyusmazsa reddeder', async () => {
    await expect(
      service.createDraft(input({ currency: 'USD', exchangeRate: 41.2 })),
    ).rejects.toThrow('Bu cari TRY ile çalışıyor');
  });

  it('TRY disi faturada kur zorunlu', async () => {
    await db
      .collection(CUSTOMERS_COLLECTION)
      .updateOne({ _id: customerId }, { $set: { currency: 'EUR' } });
    await expect(
      service.createDraft(input({ currency: 'EUR' })),
    ).rejects.toThrow('Döviz faturada kur girilmeli');
  });

  it('taslagi gunceller, siler; silineni bulamaz', async () => {
    const doc = await service.createDraft(input());
    const updated = await service.updateDraft(
      organizationId,
      doc._id,
      input({ lines: [testLine({ quantity: 1 })] }),
    );
    expect(updated.totals.payable).toBe(180000);

    await service.deleteDraft(organizationId, doc._id);
    await expect(service.findById(organizationId, doc._id)).rejects.toThrow(
      'Fatura bulunamadı',
    );
  });

  it('taslak olmayan faturayi guncellemez', async () => {
    const doc = await service.createDraft(input());
    await db
      .collection(INVOICES_COLLECTION)
      .updateOne({ _id: doc._id }, { $set: { status: 'kesildi' } });

    await expect(
      service.updateDraft(organizationId, doc._id, input()),
    ).rejects.toThrow('Yalnızca taslak fatura düzenlenebilir');
    await expect(service.deleteDraft(organizationId, doc._id)).rejects.toThrow(
      'Yalnızca taslak fatura silinebilir',
    );
  });

  it('liste: yon ve odeme durumu filtresi, baska org gorunmez', async () => {
    await service.createDraft(input());
    await service.createDraft(input({ direction: 'alis' }));
    await db.collection(INVOICES_COLLECTION).insertOne({
      organizationId: new ObjectId(),
      direction: 'satis',
      deletedAt: null,
    });

    const { docs, total } = await service.list(organizationId, {
      direction: 'satis',
      paymentStatus: 'odenmedi',
    });
    expect(total).toBe(1);
    expect(docs[0].direction).toBe('satis');
  });

  it('yanit: kalan ve odeme durumu turetilir', async () => {
    const doc = await service.createDraft(input());
    const response = service.toResponse({ ...doc, paidAmount: 100000 });

    expect(response.remaining).toBe(260000);
    expect(response.paymentStatus).toBe('kismi');
  });
});
