import { Transform } from 'class-transformer';

/**
 * Bosluklari kirpar. IsNotEmpty/MinLength kirpma yapmadigi icin, bosluktan
 * ibaret girdinin gecerli sayilmamasi bu donusume bagli.
 * String olmayan degere dokunmaz — tip hatasini validator bildirsin.
 */
export function Trim(): PropertyDecorator {
  return Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  );
}
