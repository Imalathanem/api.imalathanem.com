import { detectContentType } from './file-signature';

/**
 * Tarayicinin bildirdigi tip degistirilebilir; icerigin ilk baytlari
 * dosyanin gercekte ne oldugunu soyler.
 */
describe('detectContentType', () => {
  const bytes = (...values: number[]) => Buffer.from(values);
  const ascii = (text: string) => Buffer.from(text, 'latin1');
  const pad = (head: Buffer) => Buffer.concat([head, Buffer.alloc(16)]);

  it.each([
    ['image/jpeg', pad(bytes(0xff, 0xd8, 0xff, 0xe0))],
    ['image/png', pad(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))],
    ['image/webp', pad(ascii('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '))],
    ['application/pdf', pad(ascii('%PDF-1.7\n'))],
    ['image/heic', pad(ascii('\u0000\u0000\u0000\u0018ftypheic'))],
    ['image/heic', pad(ascii('\u0000\u0000\u0000\u0018ftypmif1'))],
  ])('%s imzasini tanir', (expected, buffer) => {
    expect(detectContentType(buffer)).toBe(expected);
  });

  it.each([
    ['html', ascii('<!DOCTYPE html><script>alert(1)</script>')],
    ['svg', ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['exe', pad(ascii('MZ\u0090\u0000'))],
    ['bos', Buffer.alloc(0)],
    ['kisa', bytes(0xff, 0xd8)],
    ['riff ama webp degil', pad(ascii('RIFF\u0000\u0000\u0000\u0000WAVEfmt '))],
  ])('%s icin null doner', (_name, buffer) => {
    expect(detectContentType(buffer)).toBeNull();
  });
});
