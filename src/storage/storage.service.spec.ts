import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
// esModuleInterop kapali ve s3rver tip yayinlamiyor: CommonJS import zorunlu.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import S3rver = require('s3rver');
import { StorageService } from './storage.service';

const BUCKET = 'imalathanem-test';
const PORT = 4569;

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

async function readStream(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks);
}

/**
 * Gercek bir S3 uyumlu sunucuya karsi calisir (s3rver).
 * Path-style/endpoint yapilandirmasindaki bir hata burada patlar —
 * R2'ye cikmadan once.
 */
describe('StorageService (S3 uyumlu sunucuya karsi)', () => {
  let server: S3rver;
  let directory: string;
  let storage: StorageService;

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 's3rver-'));

    server = new S3rver({
      port: PORT,
      address: '127.0.0.1',
      silent: true,
      directory,
      configureBuckets: [{ name: BUCKET, configs: [] }],
    });

    await server.run();

    storage = new StorageService(
      makeConfig({
        R2_ACCOUNT_ID: 'test-account',
        R2_ACCESS_KEY_ID: 'S3RVER',
        R2_SECRET_ACCESS_KEY: 'S3RVER',
        R2_BUCKET: BUCKET,
        R2_ENDPOINT: `http://127.0.0.1:${PORT}`,
      }),
    );
  }, 30_000);

  afterAll(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it('yapilandirilmis sayilir', () => {
    expect(storage.isConfigured()).toBe(true);
  });

  it('yukleme, okuma, silme akisi calisir', async () => {
    const key = 'org1/work_order/wo1/deneme.txt';
    const body = Buffer.from('olcu notu');

    await storage.put(key, body, 'text/plain');

    const head = await storage.head(key);
    expect(head).not.toBeNull();
    expect(head?.size).toBe(body.length);
    expect(head?.contentType).toBe('text/plain');

    const stream = await storage.getStream(key);
    expect(stream).not.toBeNull();

    if (!stream) {
      return;
    }

    expect((await readStream(stream)).toString()).toBe('olcu notu');

    await storage.remove(key);
    expect(await storage.head(key)).toBeNull();
  }, 30_000);

  it('olmayan nesne icin head null doner', async () => {
    expect(await storage.head('org1/work_order/wo1/yok.txt')).toBeNull();
  });
});

describe('StorageService (yapilandirilmamis)', () => {
  const storage = new StorageService(makeConfig({}));

  it('yapilandirilmamis oldugunu bildirir', () => {
    expect(storage.isConfigured()).toBe(false);
  });

  it('kullanildiginda anlasilir bir hata firlatir', async () => {
    await expect(
      storage.put('k', Buffer.from('x'), 'text/plain'),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
