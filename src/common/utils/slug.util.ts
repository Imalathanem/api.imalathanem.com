const TURKISH_CHAR_MAP: Record<string, string> = {
  ş: 's',
  Ş: 's',
  ı: 'i',
  İ: 'i',
  ğ: 'g',
  Ğ: 'g',
  ü: 'u',
  Ü: 'u',
  ö: 'o',
  Ö: 'o',
  ç: 'c',
  Ç: 'c',
};

export function slugifyOrganizationName(name: string): string {
  const normalized = name
    .trim()
    .split('')
    .map((char) => TURKISH_CHAR_MAP[char] ?? char)
    .join('')
    .toLowerCase();

  return normalized.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
