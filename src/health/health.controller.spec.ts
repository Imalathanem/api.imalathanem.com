import { ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  const withPing = (ping: () => Promise<unknown>) =>
    new HealthController({
      getCatalogDb: () => ({ command: ping }),
    } as unknown as DatabaseService);

  it('veritabani yanit verirse ok', async () => {
    await expect(withPing(async () => ({ ok: 1 })).check()).resolves.toEqual({
      status: 'ok',
      db: 'up',
    });
  });

  it('veritabani yoksa 503', async () => {
    await expect(
      withPing(async () => {
        throw new Error('baglanti yok');
      }).check(),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
