import * as argon2 from 'argon2';
import { hashPassword } from './password-hash';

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
});
