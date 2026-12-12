/**
 * Uygulama acilirken ortam degiskenlerini dogrular. Eksik ya da guvensiz
 * yapilandirmada sunucu hic ayaga kalkmaz; hatalarin hepsi tek mesajda yazilir.
 */
const WEAK_SECRET_MARKERS = ['change-me', 'changeme', 'secret', 'dev-'];
const MIN_SECRET_LENGTH = 32;

export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const errors: string[] = [];
  const read = (key: string): string => {
    const value = config[key];
    return typeof value === 'string' ? value.trim() : '';
  };

  if (!read('MONGODB_URI')) {
    errors.push('MONGODB_URI zorunlu.');
  }

  const secret = read('JWT_ACCESS_SECRET');
  if (!secret) {
    errors.push('JWT_ACCESS_SECRET zorunlu.');
  }

  if (read('NODE_ENV') === 'production') {
    const lower = secret.toLowerCase();
    if (
      secret &&
      (secret.length < MIN_SECRET_LENGTH ||
        WEAK_SECRET_MARKERS.some((marker) => lower.includes(marker)))
    ) {
      errors.push(
        `JWT_ACCESS_SECRET production icin zayif: en az ${MIN_SECRET_LENGTH} karakter rastgele deger olmali ` +
          "(uretmek icin: node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\").",
      );
    }

    const origins = read('CORS_ORIGINS');
    if (!origins) {
      errors.push(
        'CORS_ORIGINS production icin zorunlu (orn. https://panel.imalathanem.com).',
      );
    } else if (/localhost|127\.0\.0\.1/.test(origins)) {
      errors.push('CORS_ORIGINS production ortaminda localhost iceremez.');
    }

    // Ops oturum cerezi bu gizli degerle imzalanir; anahtar tanimliysa zorunlu.
    const opsSecret = read('OPS_SESSION_SECRET');
    if (
      read('OPS_ACCESS_KEY') &&
      (opsSecret.length < MIN_SECRET_LENGTH ||
        WEAK_SECRET_MARKERS.some((marker) =>
          opsSecret.toLowerCase().includes(marker),
        ))
    ) {
      errors.push(
        `OPS_SESSION_SECRET production icin zorunlu: en az ${MIN_SECRET_LENGTH} karakter rastgele deger olmali.`,
      );
    }

    // Sifre sifirlama e-postasindaki baglanti bu adrese gider.
    if (!/^https:\/\//.test(read('PANEL_URL'))) {
      errors.push(
        'PANEL_URL production icin zorunlu ve https olmali (orn. https://panel.imalathanem.com).',
      );
    }
  }

  if (errors.length > 0) {
    throw new Error(`Ortam degiskenleri gecersiz:\n- ${errors.join('\n- ')}`);
  }

  return config;
}
