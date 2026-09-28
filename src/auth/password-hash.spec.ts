import * as argon2 from 'argon2';
import {
  activeHashCount,
  hashPassword,
  MAX_CONCURRENT_HASHES,
  verifyPassword,
} from './password-hash';

describe('hashPassword', () => {
  it('argon2id, 19 MiB, 2 tur kullanir', async () => {
    const hash = await hashPassword('Sifre1234');

    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).toContain('m=19456');
    expect(hash).toContain('t=2');
    expect(hash).toContain('p=1');
    expect(await argon2.verify(hash, 'Sifre1234')).toBe(true);
  });

  it('eski varsayilan ayarla uretilmis hash yine dogrulanir', async () => {
    const legacy = await argon2.hash('Sifre1234');

    expect(await argon2.verify(legacy, 'Sifre1234')).toBe(true);
  });

  it('ayni anda en fazla sinir kadar islem calisir, fazlasi bekler', async () => {
    let peak = 0;
    const hash = await hashPassword('Sifre1234');
    const timer = setInterval(() => {
      peak = Math.max(peak, activeHashCount());
    }, 1);

    const results = await Promise.all(
      Array.from({ length: 12 }, () => verifyPassword(hash, 'Sifre1234')),
    );
    clearInterval(timer);

    expect(results.every(Boolean)).toBe(true);
    expect(peak).toBeLessThanOrEqual(MAX_CONCURRENT_HASHES);
    expect(activeHashCount()).toBe(0);
  });
});
