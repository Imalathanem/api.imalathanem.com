import { AllowedContentType } from './file.constants';

/** HEIC/HEIF ailesinin ftyp markalari (iPhone fotograflari). */
const HEIC_BRANDS = [
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'mif1',
  'msf1',
];

function startsWith(buffer: Buffer, signature: number[], offset = 0): boolean {
  if (buffer.length < offset + signature.length) {
    return false;
  }
  return signature.every((byte, index) => buffer[offset + index] === byte);
}

function asciiAt(buffer: Buffer, offset: number, length: number): string {
  if (buffer.length < offset + length) {
    return '';
  }
  return buffer.toString('latin1', offset, offset + length);
}

/**
 * Dosyanin ilk baytlarindan gercek tipini bulur. Izin verilen tiplerden
 * biri degilse null: HTML/SVG gibi betik tasiyabilen icerik sizmasin.
 */
export function detectContentType(buffer: Buffer): AllowedContentType | null {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }

  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }

  if (asciiAt(buffer, 0, 4) === 'RIFF' && asciiAt(buffer, 8, 4) === 'WEBP') {
    return 'image/webp';
  }

  if (asciiAt(buffer, 0, 5) === '%PDF-') {
    return 'application/pdf';
  }

  if (
    asciiAt(buffer, 4, 4) === 'ftyp' &&
    HEIC_BRANDS.includes(asciiAt(buffer, 8, 4))
  ) {
    return 'image/heic';
  }

  return null;
}
