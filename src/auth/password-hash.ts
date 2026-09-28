import * as argon2 from 'argon2';

/**
 * OWASP onerisi (argon2id, 19 MiB, 2 tur, 1 is parcacigi). Kutuphane
 * varsayilani 64 MiB idi: ayni anda 20 giris ~1,3 GB bellek demekti ve kucuk
 * sunucuda "Memory allocation error" ile 500 donuyordu. Eski hash'ler kendi
 * parametrelerini tasidigi icin dogrulama degismez.
 */
export const PASSWORD_HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, PASSWORD_HASH_OPTIONS);
}
