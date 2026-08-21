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

/**
 * Gercek bir S3 uyumlu sunucuya karsi calisir (s3rver).
 * Imza dogrulamasi sunucu tarafinda yapildigi icin path-style/endpoint
 * yapilandirmasindaki bir hata burada patlar — R2'ye cikmadan once.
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

  it('imzali baglantiyla yukleme, okuma, silme akisi calisir', async () => {
    const key = 'org1/work_order/wo1/deneme.txt';
    const body = 'olcu notu';

    const uploadUrl = await storage.createUploadUrl(key, 'text/plain');

    // Path-style zorunlu: bucket adi ana makine adinda degil yolda olmali.
    expect(uploadUrl).toContain(`/${BUCKET}/${key}`);
    expect(uploadUrl).not.toContain(`${BUCKET}.127.0.0.1`);

    const put = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body,
    });
    expect(put.ok).toBe(true);

    const head = await storage.head(key);
    expect(head).not.toBeNull();
    expect(head?.size).toBe(Buffer.byteLength(body));
    expect(head?.contentType).toBe('text/plain');

    const downloadUrl = await storage.createDownloadUrl(key, 'deneme.txt');
    const get = await fetch(downloadUrl);
    expect(get.status).toBe(200);
    expect(await get.text()).toBe(body);

    await storage.remove(key);
    expect(await storage.head(key)).toBeNull();
  }, 30_000);

  it('olmayan nesne icin head null doner', async () => {
    expect(await storage.head('org1/work_order/wo1/yok.txt')).toBeNull();
  });

  it('herkese acik taban adres verilmediyse publicUrl null', () => {
    expect(storage.publicUrl('a/b.txt')).toBeNull();
  });

  it('herkese acik taban adres verilirse tam URL uretir', () => {
    const withPublic = new StorageService(
      makeConfig({
        R2_ACCOUNT_ID: 'x',
        R2_ACCESS_KEY_ID: 'x',
        R2_SECRET_ACCESS_KEY: 'x',
        R2_BUCKET: 'x',
        R2_PUBLIC_BASE_URL: 'https://cdn.ornek.com/',
      }),
    );

    expect(withPublic.publicUrl('a/b.txt')).toBe(
      'https://cdn.ornek.com/a/b.txt',
    );
  });
});

describe('StorageService (yapilandirilmamis)', () => {
  const storage = new StorageService(makeConfig({}));

  it('yapilandirilmamis oldugunu bildirir', () => {
    expect(storage.isConfigured()).toBe(false);
  });

  it('kullanildiginda anlasilir bir hata firlatir', async () => {
    await expect(storage.createUploadUrl('k', 'text/plain')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
