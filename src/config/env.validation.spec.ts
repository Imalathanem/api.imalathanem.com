import { validateEnv } from './env.validation';

/**
 * Yanlis yapilandirmayla ayaga kalkmak sessizce guvensiz calismaktir:
 * production'da varsayilan sirla imzalanan token herkes tarafindan uretilebilir.
 */
describe('validateEnv', () => {
  const strongSecret = 'a'.repeat(24) + 'Zx9!kLm2Qw8#rT5v';

  const base = {
    MONGODB_URI: 'mongodb://127.0.0.1:27017',
    JWT_ACCESS_SECRET: strongSecret,
  };

  it('gelistirmede zayif sir kabul edilir', () => {
    expect(() =>
      validateEnv({
        ...base,
        JWT_ACCESS_SECRET: 'dev-access-secret-change-me',
      }),
    ).not.toThrow();
  });

  it('zorunlu degisken yoksa acilmaz', () => {
    expect(() => validateEnv({ JWT_ACCESS_SECRET: strongSecret })).toThrow(
      /MONGODB_URI/,
    );
    expect(() => validateEnv({ MONGODB_URI: base.MONGODB_URI })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  describe('production', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://panel.imalathanem.com',
      PANEL_URL: 'https://panel.imalathanem.com',
    };

    it('guclu sir ve gercek alan adiyla acilir', () => {
      expect(() => validateEnv(prod)).not.toThrow();
    });

    it.each(['dev-access-secret-change-me', 'kisa-sir'])(
      'zayif sirla acilmaz: %s',
      (secret) => {
        expect(() =>
          validateEnv({ ...prod, JWT_ACCESS_SECRET: secret }),
        ).toThrow(/JWT_ACCESS_SECRET/);
      },
    );

    it('CORS_ORIGINS yoksa veya localhost iceriyorsa acilmaz', () => {
      expect(() => validateEnv({ ...prod, CORS_ORIGINS: '' })).toThrow(
        /CORS_ORIGINS/,
      );
      expect(() =>
        validateEnv({ ...prod, CORS_ORIGINS: 'http://localhost:5173' }),
      ).toThrow(/CORS_ORIGINS/);
    });

    it('PANEL_URL yoksa veya https degilse acilmaz (e-posta baglantilari)', () => {
      expect(() => validateEnv({ ...prod, PANEL_URL: '' })).toThrow(
        /PANEL_URL/,
      );
      expect(() =>
        validateEnv({ ...prod, PANEL_URL: 'http://panel.imalathanem.com' }),
      ).toThrow(/PANEL_URL/);
    });

    it('tum hatalari tek seferde soyler', () => {
      expect(() =>
        validateEnv({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'x' }),
      ).toThrow(/MONGODB_URI[\s\S]*JWT_ACCESS_SECRET[\s\S]*CORS_ORIGINS/);
    });
  });
});
