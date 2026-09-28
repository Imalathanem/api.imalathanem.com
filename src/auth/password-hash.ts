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

/**
 * Ayni anda en fazla bu kadar hash/dogrulama: bellek ust siniri ~76 MiB.
 * Fazlasi hata vermek yerine sirada bekler (giris birkac ms gecikir).
 */
export const MAX_CONCURRENT_HASHES = 4;

let active = 0;
const waiting: Array<() => void> = [];

async function withHashSlot<T>(work: () => Promise<T>): Promise<T> {
  if (active < MAX_CONCURRENT_HASHES) {
    active += 1;
  } else {
    // Slot biten islemden dogrudan devralinir; sayac degismez. Boylece
    // uyanma aninda araya giren yeni istek siniri asamaz.
    await new Promise<void>((resolve) => waiting.push(resolve));
  }

  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      active -= 1;
    }
  }
}

export function hashPassword(password: string): Promise<string> {
  return withHashSlot(() => argon2.hash(password, PASSWORD_HASH_OPTIONS));
}

export function verifyPassword(
  hash: string,
  password: string,
): Promise<boolean> {
  return withHashSlot(() => argon2.verify(hash, password));
}

/** Test icin: o an calisan islem sayisi. */
export function activeHashCount(): number {
  return active;
}
