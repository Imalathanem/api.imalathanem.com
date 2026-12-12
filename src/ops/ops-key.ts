import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';

const KEY_PATTERN = /^[a-f0-9]{64}$/;

/** Operasyon anahtarı tanımlı değilse ops erişimi kapalıdır. */
export function isValidOpsKey(
  config: ConfigService,
  candidate: string | undefined,
): boolean {
  const key = config.get<string>('OPS_ACCESS_KEY');
  if (!key || !KEY_PATTERN.test(key) || !candidate) return false;
  if (!KEY_PATTERN.test(candidate)) return false;
  return timingSafeEqual(
    Buffer.from(key, 'hex'),
    Buffer.from(candidate, 'hex'),
  );
}
