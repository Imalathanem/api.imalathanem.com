import { MongoMemoryReplSet } from 'mongodb-memory-server';

export interface TestMongo {
  getUri(): string;
  stop(): Promise<unknown>;
}

/**
 * Testler tek bir MongoDB sunucusunu paylasir (jest globalSetup). Her test
 * dosyasinin kendi sunucusunu ayni anda baslatmasi Windows'ta yuk altinda
 * baglanti koparmalarina (ECONNRESET) yol aciyordu. Tek dosya calistirilirken
 * paylasilan sunucu yoksa kendi sunucusunu acar.
 */
export async function startTestMongo(): Promise<TestMongo> {
  const shared = process.env.TEST_MONGO_URI;

  if (shared) {
    return { getUri: () => shared, stop: async () => undefined };
  }

  return MongoMemoryReplSet.create({ replSet: { count: 1 } });
}

/** Paralel test dosyalari birbirinin verisine dokunmasin. */
export function uniqueDbName(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `t_${process.pid}_${Date.now().toString(36)}_${random}`;
}
