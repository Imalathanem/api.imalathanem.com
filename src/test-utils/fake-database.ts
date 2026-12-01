import { ClientSession, Db, MongoClient } from 'mongodb';
import { DatabaseService } from '../database/database.service';

/**
 * Servis testleri DatabaseService'i elle kurar. withTransaction gercek
 * oturumla calisir ki transaction davranisi (geri alma) test edilebilsin.
 */
export function fakeDatabase(client: MongoClient, db: Db): DatabaseService {
  return {
    getCatalogDb: () => db,
    withTransaction: async <T>(
      fn: (session: ClientSession) => Promise<T>,
    ): Promise<T> => {
      const session = client.startSession();
      try {
        let result!: T;
        await session.withTransaction(async () => {
          result = await fn(session);
        });
        return result;
      } finally {
        await session.endSession();
      }
    },
  } as unknown as DatabaseService;
}
