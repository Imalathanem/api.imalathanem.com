/** Imalathane pratiginde gereken tipler: is fotograflari, olcu/teklif belgeleri. */
export const ALLOWED_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'application/pdf',
] as const;

export type AllowedContentType = (typeof ALLOWED_CONTENT_TYPES)[number];

export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export function isAllowedContentType(
  value: string,
): value is AllowedContentType {
  return (ALLOWED_CONTENT_TYPES as readonly string[]).includes(value);
}

export const FILE_OWNER_ENTITIES = [
  'work_order',
  'production',
  'shipment',
  'customer',
  'stock',
] as const;

export type FileOwnerEntity = (typeof FILE_OWNER_ENTITIES)[number];

/**
 * Kaydin alt baglami. Olcu adimi fotograflari is emrinin genel dosyalarindan
 * ayrilsin diye tutulur; verilmezse genel ek sayilir.
 */
export const FILE_PURPOSES = ['olcu'] as const;

export type FilePurpose = (typeof FILE_PURPOSES)[number];

/** Liste filtresi: saklanan amaclar + amacsiz (genel) kayitlar. */
export const FILE_LIST_PURPOSES = [...FILE_PURPOSES, 'untagged'] as const;

export type FileListPurpose = (typeof FILE_LIST_PURPOSES)[number];

export function isFilePurpose(value: string): value is FilePurpose {
  return (FILE_PURPOSES as readonly string[]).includes(value);
}

export const FILE_OWNER_LABELS: Record<FileOwnerEntity, string> = {
  work_order: 'İş emri',
  production: 'Üretim emri',
  shipment: 'Sevkiyat',
  customer: 'Cari',
  stock: 'Stok kartı',
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Dosya adini nesne anahtarinda guvenli hale getirir.
 * Turkce karakterler korunmaz; orijinal ad ayri alanda saklanir.
 */
export function toSafeKeySegment(name: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return normalized.slice(0, 80) || 'dosya';
}
