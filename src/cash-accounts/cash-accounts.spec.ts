import { Db, MongoClient, ObjectId } from 'mongodb';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { CashAccountsService } from './cash-accounts.service';
import {
  CASH_ACCOUNTS_COLLECTION,
  CASH_MOVEMENTS_COLLECTION,
} from './documents/cash-account.document';

describe('CashAccountsService', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: CashAccountsService;
  const organizationId = new ObjectId();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    service = new CashAccountsService(fakeDatabase(client, db));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(CASH_ACCOUNTS_COLLECTION).deleteMany({});
    await db.collection(CASH_MOVEMENTS_COLLECTION).deleteMany({});
  });

  const create = (
    overrides: Partial<Parameters<CashAccountsService['create']>[0]> = {},
  ) =>
    service.create({
      organizationId,
      kind: 'banka',
      name: 'Ziraat TL',
      currency: 'TRY',
      iban: null,
      openingBalance: 0,
      actorName: 'Patron',
      ...overrides,
    });

  it('ilk listede varsayilan TRY kasa acar, ikincide tekrar acmaz', async () => {
    await service.ensureDefault(organizationId);
    await service.ensureDefault(organizationId);
    const accounts = await service.list(organizationId, false);

    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      kind: 'kasa',
      name: 'Kasa',
      currency: 'TRY',
      balance: 0,
    });
  });

  it('acilis bakiyesini hareketle yazar', async () => {
    const account = await create({ openingBalance: 500000 });
    expect(account.balance).toBe(500000);

    const { docs } = await service.movements(organizationId, account._id, {});
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ type: 'acilis', amount: 500000 });
  });

  it('virman: iki hareket, iki bakiye', async () => {
    const from = await create({
      name: 'Kasa',
      kind: 'kasa',
      openingBalance: 100000,
    });
    const to = await create();

    await service.transfer({
      organizationId,
      fromAccountId: from._id,
      toAccountId: to._id,
      amount: 40000,
      at: new Date(),
      note: 'Bankaya yatırıldı',
      actorName: 'Patron',
    });

    const [a, b] = await Promise.all([
      service.findActive(organizationId, from._id),
      service.findActive(organizationId, to._id),
    ]);
    expect(a.balance).toBe(60000);
    expect(b.balance).toBe(40000);
  });

  it('farkli para birimli virmani reddeder', async () => {
    const from = await create();
    const to = await create({ name: 'USD hesap', currency: 'USD' });

    await expect(
      service.transfer({
        organizationId,
        fromAccountId: from._id,
        toAccountId: to._id,
        amount: 100,
        at: new Date(),
        note: null,
        actorName: 'Patron',
      }),
    ).rejects.toThrow('Farklı para birimli hesaplar arasında virman yapılamaz');
  });

  it('bakiyesi olan hesabi arsivlemez, sifirsa arsivler ve listeden dusurur', async () => {
    const account = await create({ openingBalance: 100 });
    await expect(service.archive(organizationId, account._id)).rejects.toThrow(
      'Bakiyesi sıfır olmayan hesap arşivlenemez',
    );

    const empty = await create({ name: 'Boş' });
    await service.archive(organizationId, empty._id);
    const names = (await service.list(organizationId, false)).map(
      (a) => a.name,
    );
    expect(names).not.toContain('Boş');
  });

  it('hareketi ters kayitla geri alir', async () => {
    const account = await create();
    const movement = await service.postMovement({
      organizationId,
      accountId: account._id,
      at: new Date(),
      type: 'tahsilat',
      amount: 2500,
      actorName: 'Patron',
    });

    const database = fakeDatabase(client, db);
    await database.withTransaction((session) =>
      service.reverseMovement(organizationId, movement._id, 'Patron', session),
    );

    expect(
      (await service.findActive(organizationId, account._id)).balance,
    ).toBe(0);
    const original = await db
      .collection(CASH_MOVEMENTS_COLLECTION)
      .findOne({ _id: movement._id });
    expect(original?.status).toBe('reversed');
  });
});
