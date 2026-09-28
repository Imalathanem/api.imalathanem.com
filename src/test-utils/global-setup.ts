import { MongoMemoryServer } from 'mongodb-memory-server';

export default async function globalSetup(): Promise<void> {
  const server = await MongoMemoryServer.create();
  (globalThis as { __TEST_MONGO__?: MongoMemoryServer }).__TEST_MONGO__ =
    server;
  process.env.TEST_MONGO_URI = server.getUri();
}
