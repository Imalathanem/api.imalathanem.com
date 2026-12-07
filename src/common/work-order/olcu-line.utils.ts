import { BadRequestException } from '@nestjs/common';
import { StockUnit } from '../stock/stock.constants';
import { DiscountType, resolveDiscountAmount } from './quote.utils';

export interface OlcuLineInput {
  productId?: string | null;
  productName: string;
  unit: StockUnit;
  width?: number | null;
  length?: number | null;
  quantity?: number | null;
  /** Olcu adiminda opsiyonel: fiyat teklifte netlesir. */
  unitPrice?: number | null;
  /** Yalnizca teklif kaleminde: kalem iskontosu (tutar TL ya da yuzde). */
  discountType?: DiscountType | null;
  discountValue?: number | null;
}

export interface OlcuLineComputed extends OlcuLineInput {
  productId: string | null;
  productName: string;
  unit: StockUnit;
  width: number | null;
  length: number | null;
  quantity: number | null;
  unitPrice: number | null;
  /** Kalem iskontosu dusulmus net tutar. */
  lineTotal: number;
  /** Yalnizca iskontolu kalemde dolu. */
  discountAmount?: number;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Birim tipine gore olculen miktari dondurur. */
export function olcuLineMeasure(
  line: Pick<OlcuLineInput, 'unit' | 'width' | 'length' | 'quantity'>,
): number {
  switch (line.unit) {
    case 'metrekare':
      return (line.width ?? 0) * (line.length ?? 0);
    case 'metre':
      return line.length ?? 0;
    case 'adet':
    case 'kg':
    case 'takim':
      return line.quantity ?? 0;
    default:
      return line.quantity ?? 0;
  }
}

export function olcuLineTotal(
  line: Pick<
    OlcuLineInput,
    'unit' | 'width' | 'length' | 'quantity' | 'unitPrice'
  >,
): number {
  return roundMoney(olcuLineMeasure(line) * (line.unitPrice ?? 0));
}

/** Kalem iskontosu dusulmus tutar ve iskonto (TL). */
export function olcuLineNet(
  line: Pick<
    OlcuLineInput,
    | 'unit'
    | 'width'
    | 'length'
    | 'quantity'
    | 'unitPrice'
    | 'discountType'
    | 'discountValue'
  >,
): { lineTotal: number; discountAmount: number } {
  const gross = olcuLineTotal(line);
  const discountAmount = resolveDiscountAmount(
    gross,
    line.discountType,
    line.discountValue,
  );
  return { lineTotal: roundMoney(gross - discountAmount), discountAmount };
}

export function sumOlcuLines(
  lines: Pick<OlcuLineComputed, 'lineTotal'>[],
): number {
  return roundMoney(lines.reduce((sum, line) => sum + line.lineTotal, 0));
}

export function assertOlcuLineValid(line: OlcuLineInput, index: number): void {
  const row = index + 1;
  const name = line.productName?.trim();
  if (!name) {
    throw new BadRequestException(`Satır ${row}: ürün adı zorunludur`);
  }

  if ((line.unitPrice ?? 0) < 0) {
    throw new BadRequestException(`Satır ${row}: birim fiyat negatif olamaz`);
  }

  switch (line.unit) {
    case 'metrekare':
      if ((line.width ?? 0) <= 0 || (line.length ?? 0) <= 0) {
        throw new BadRequestException(`Satır ${row}: en ve boy girin`);
      }
      return;
    case 'metre':
      if ((line.length ?? 0) <= 0) {
        throw new BadRequestException(`Satır ${row}: uzunluk girin`);
      }
      return;
    default:
      if ((line.quantity ?? 0) <= 0) {
        throw new BadRequestException(`Satır ${row}: miktar girin`);
      }
  }
}

export function normalizeOlcuLine(line: OlcuLineInput): OlcuLineComputed {
  const normalized: OlcuLineComputed = {
    productId: line.productId?.trim() || null,
    productName: line.productName.trim(),
    unit: line.unit,
    width: line.unit === 'metrekare' ? (line.width ?? null) : null,
    length:
      line.unit === 'metrekare' || line.unit === 'metre'
        ? (line.length ?? null)
        : null,
    quantity:
      line.unit === 'metrekare' || line.unit === 'metre'
        ? null
        : (line.quantity ?? null),
    unitPrice: line.unitPrice ?? null,
    lineTotal: 0,
  };

  const { lineTotal, discountAmount } = olcuLineNet({
    ...normalized,
    discountType: line.discountType,
    discountValue: line.discountValue,
  });
  normalized.lineTotal = lineTotal;
  if (discountAmount > 0) {
    normalized.discountType = line.discountType ?? 'tutar';
    normalized.discountValue = line.discountValue ?? 0;
    normalized.discountAmount = discountAmount;
  }
  return normalized;
}

export function normalizeOlcuLines(lines: OlcuLineInput[]): OlcuLineComputed[] {
  return lines.map((line, index) => {
    assertOlcuLineValid(line, index);
    return normalizeOlcuLine(line);
  });
}

/** Teklif kalemleri olcu satiri bicimindedir ama birim fiyat zorunludur. */
export function normalizeQuoteLines(
  lines: OlcuLineInput[],
): OlcuLineComputed[] {
  return lines.map((line, index) => {
    assertOlcuLineValid(line, index);
    if (line.unitPrice === null || line.unitPrice === undefined) {
      throw new BadRequestException(`Satır ${index + 1}: birim fiyat girin`);
    }
    return normalizeOlcuLine(line);
  });
}

export function summarizeOlcuLines(lines: OlcuLineComputed[]): string {
  return lines
    .map((line) => {
      const measure = olcuLineMeasure(line);
      return `${line.productName} (${measure} ${line.unit})`;
    })
    .join('; ');
}
