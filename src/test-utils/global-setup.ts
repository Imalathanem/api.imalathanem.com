import { MongoMemoryReplSet } from 'mongodb-memory-server';

/** Muhasebe yazmalari transaction kullanir; transaction replica set ister. */
export default async function globalSetup(): Promise<void> {
  const server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  (globalThis as { __TEST_MONGO__?: MongoMemoryReplSet }).__TEST_MONGO__ =
    server;
  process.env.TEST_MONGO_URI = server.getUri();
}
