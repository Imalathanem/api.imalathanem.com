import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { Db, MongoClient, ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { SessionsService } from '../sessions/sessions.service';
import { USERS_COLLECTION } from './documents/user.document';
import { UserDocument } from './types/user.types';
import {
  LOGIN_LOCK_MS,
  MAX_FAILED_LOGINS,
  UsersService,
} from './users.service';

/**
 * Hatali giris sayaci gercek MongoDB'de atomik artmali: paralel denemeler
 * sayaci ezmemeli, esik asilinca hesap kilitlenip sayac sifirlanmali.
 */
describe('UsersService hatali giris kilidi', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: UsersService;

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());

    service = new UsersService(
      { getCatalogDb: () => db } as unknown as DatabaseService,
      {} as OrganizationsService,
      {} as SessionsService,
      {} as never,
    );
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  const insertUser = async (): Promise<ObjectId> => {
    const _id = new ObjectId();
    await db.collection(USERS_COLLECTION).insertOne({
      _id,
      email: `${_id.toHexString()}@ornek.com`,
    });
    return _id;
  };

  const read = (id: ObjectId) =>
    db.collection<UserDocument>(USERS_COLLECTION).findOne({ _id: id });

  it('esikten once yalnizca sayaci arttirir', async () => {
    const id = await insertUser();

    for (let i = 0; i < MAX_FAILED_LOGINS - 1; i += 1) {
      await service.recordFailedLogin(id);
    }

    const user = await read(id);
    expect(user?.failedLoginCount).toBe(MAX_FAILED_LOGINS - 1);
    expect(user?.lockedUntil ?? null).toBeNull();
  });

  it('esikte hesabi kilitler ve sayaci sifirlar', async () => {
    const id = await insertUser();
    const before = Date.now();

    await Promise.all(
      Array.from({ length: MAX_FAILED_LOGINS }, () =>
        service.recordFailedLogin(id),
      ),
    );

    const user = await read(id);
    expect(user?.failedLoginCount).toBe(0);
    expect(user?.lockedUntil?.getTime()).toBeGreaterThanOrEqual(
      before + LOGIN_LOCK_MS - 1_000,
    );
  });

  it('sifirlama sayaci ve kilidi temizler', async () => {
    const id = await insertUser();
    await service.recordFailedLogin(id);

    await service.resetFailedLogins(id);

    const user = await read(id);
    expect(user?.failedLoginCount).toBe(0);
    expect(user?.lockedUntil).toBeNull();
  });
});
