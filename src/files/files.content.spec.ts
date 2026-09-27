import { BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { StorageService } from '../storage/storage.service';
import { FilesService } from './files.service';

/**
 * Yuklenen dosyanin tipi icerikten belirlenir: tarayicinin bildirdigi
 * tip yalan olabilir (HTML'i image/png diye yollamak gibi).
 */
describe('FilesService icerik kontrolu', () => {
  const service = new FilesService({} as DatabaseService, {} as StorageService);

  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(32),
  ]);
  const html = Buffer.from('<html><script>alert(1)</script></html>');

  it('gercek icerik tipini dondurur', () => {
    expect(service.assertFile(png)).toBe('image/png');
  });

  it('image/png diye gelen HTML reddedilir', () => {
    expect(() => service.assertFile(html)).toThrow(BadRequestException);
  });

  it('bos dosya reddedilir', () => {
    expect(() => service.assertFile(Buffer.alloc(0))).toThrow(
      BadRequestException,
    );
  });
});
