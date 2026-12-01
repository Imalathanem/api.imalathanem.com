import { Db, MongoClient, ObjectId } from 'mongodb';
import { CashAccountsService } from '../cash-accounts/cash-accounts.service';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { INVOICES_COLLECTION } from '../invoices/documents/invoice.document';
import { LEDGER_ENTRIES_COLLECTION } from '../ledger/documents/ledger-entry.document';
import { LedgerService } from '../ledger/ledger.service';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: PaymentsService;
  let cash: CashAccountsService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();
  let accountId: ObjectId;

  const insertInvoice = async (
    payable: number,
    due: string | null,
    overrides: Record<string, unknown> = {},
  ): Promise<ObjectId> => {
    const _id = new ObjectId();
    await db.collection(INVOICES_COLLECTION).insertOne({
      _id,
      organizationId,
      customerId,
      direction: 'satis',
      type: 'SATIS',
      status: 'kesildi',
      number: `UST2026${_id.toHexString().slice(-9)}`,
      issueDate: new Date('2026-09-01'),
      dueDate: due ? new Date(due) : null,
      currency: 'TRY',
      totals: { payable },
      paidAmount: 0,
      deletedAt: null,
      ...overrides,
    });
    return _id;
  };

  const paid = async (id: ObjectId) =>
    (await db.collection(INVOICES_COLLECTION).findOne({ _id: id }))?.paidAmount;
  const balance = async () =>
    (await db.collection(CUSTOMERS_COLLECTION).findOne({ _id: customerId }))
      ?.balance;

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .createIndex({ organizationId: 1, id: 1 }, { unique: true });
    const database = fakeDatabase(client, db);
    cash = new CashAccountsService(database);
    service = new PaymentsService(database, new LedgerService(database), cash);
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
      'payments',
      'cash_accounts',
      'cash_movements',
    ]) {
      await db.collection(name).deleteMany({});
    }
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Yapı A.Ş.',
      type: 'musteri',
      currency: 'TRY',
      balance: 300,
      deletedAt: null,
    });
    accountId = (
      await cash.create({
        organizationId,
        kind: 'kasa',
        name: 'Kasa',
        currency: 'TRY',
        iban: null,
        openingBalance: 0,
        actorName: 'Patron',
      })
    )._id;
  });

  const base = {
    direction: 'tahsilat' as const,
    method: 'nakit' as const,
    date: new Date('2026-10-01'),
    note: null,
    actorName: 'Patron',
  };

  it('otomatik dagitir: defter, kasa, faturalar tek seferde', async () => {
    const older = await insertInvoice(10000, '2026-09-15');
    const newer = await insertInvoice(20000, '2026-10-15');

    const payment = await service.create({
      ...base,
      organizationId,
      customerId,
      accountId,
      amount: 15000,
      allocations: null,
    });

    expect(payment.allocations.map((a) => a.amount)).toEqual([10000, 5000]);
    expect(service.toResponse(payment).customerName).toBe('Yapı A.Ş.');
    expect(await paid(older)).toBe(10000);
    expect(await paid(newer)).toBe(5000);
    expect(await balance()).toBe(150);
    expect((await cash.findActive(organizationId, accountId)).balance).toBe(
      15000,
    );
  });

  it('acik fatura yoksa avans olarak kalir', async () => {
    const payment = await service.create({
      ...base,
      organizationId,
      customerId,
      accountId,
      amount: 5000,
      allocations: null,
    });
    expect(payment.allocations).toEqual([]);
    expect(service.toResponse(payment).unallocated).toBe(5000);
  });

  it('elle dagitimda fatura kalanini asamaz', async () => {
    const invoice = await insertInvoice(10000, null);
    await expect(
      service.create({
        ...base,
        organizationId,
        customerId,
        accountId,
        amount: 20000,
        allocations: [{ invoiceId: invoice, amount: 15000 }],
      }),
    ).rejects.toThrow('Dağıtım faturanın kalan tutarını aşıyor');
    expect(await paid(invoice)).toBe(0);
    expect(await balance()).toBe(300);
  });

  it('tahsilat yalnizca satis faturalarina baglanir', async () => {
    const purchase = await insertInvoice(10000, null, { direction: 'alis' });
    await expect(
      service.create({
        ...base,
        organizationId,
        customerId,
        accountId,
        amount: 10000,
        allocations: [{ invoiceId: purchase, amount: 10000 }],
      }),
    ).rejects.toThrow('Bu fatura bu işleme bağlanamaz');
  });

  it('hesap ve cari para birimi uyusmali', async () => {
    const usd = await cash.create({
      organizationId,
      kind: 'banka',
      name: 'USD',
      currency: 'USD',
      iban: null,
      openingBalance: 0,
      actorName: 'Patron',
    });
    await expect(
      service.create({
        ...base,
        organizationId,
        customerId,
        accountId: usd._id,
        amount: 100,
        allocations: null,
      }),
    ).rejects.toThrow(
      'Hesabın para birimi (USD) carinin para birimiyle (TRY) aynı olmalı',
    );
  });

  it('avansi sonradan faturaya baglar', async () => {
    const payment = await service.create({
      ...base,
      organizationId,
      customerId,
      accountId,
      amount: 8000,
      allocations: [],
    });
    const invoice = await insertInvoice(10000, null);

    const updated = await service.allocate(organizationId, payment._id, [
      { invoiceId: invoice, amount: 8000 },
    ]);
    expect(updated.allocations).toHaveLength(1);
    expect(await paid(invoice)).toBe(8000);

    await expect(
      service.allocate(organizationId, payment._id, [
        { invoiceId: invoice, amount: 1 },
      ]),
    ).rejects.toThrow('Dağıtım ödemenin boşta kalan tutarını aşıyor');
  });

  it('iptal: defter, kasa, fatura geri doner', async () => {
    const invoice = await insertInvoice(10000, null);
    const payment = await service.create({
      ...base,
      organizationId,
      customerId,
      accountId,
      amount: 10000,
      allocations: null,
    });

    const cancelled = await service.cancel(
      organizationId,
      payment._id,
      'Patron',
    );
    expect(cancelled.status).toBe('reversed');
    expect(cancelled.allocations).toEqual([]);
    expect(await paid(invoice)).toBe(0);
    expect(await balance()).toBe(300);
    expect((await cash.findActive(organizationId, accountId)).balance).toBe(0);
  });

  it('odeme: tedarikci alis faturasina, kasadan cikis', async () => {
    const purchase = await insertInvoice(4000, null, { direction: 'alis' });
    const payment = await service.create({
      ...base,
      direction: 'odeme',
      organizationId,
      customerId,
      accountId,
      amount: 4000,
      allocations: null,
    });

    expect(payment.allocations[0].invoiceId).toEqual(purchase);
    expect((await cash.findActive(organizationId, accountId)).balance).toBe(
      -4000,
    );
    expect(await balance()).toBe(340);
  });

  it('acik faturalar: yalniz kalan > 0 ve kesilmis olanlar', async () => {
    await insertInvoice(10000, null);
    await insertInvoice(10000, null, { paidAmount: 10000 });
    await insertInvoice(10000, null, { status: 'taslak' });
    await insertInvoice(10000, null, { status: 'iptal' });

    const open = await service.openInvoices(
      organizationId,
      customerId,
      'tahsilat',
    );
    expect(open).toHaveLength(1);
    expect(open[0].remaining).toBe(10000);
  });
});
