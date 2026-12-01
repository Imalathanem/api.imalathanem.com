export interface OpenInvoice {
  invoiceId: string;
  remaining: number;
  dueDate: Date | null;
  issueDate: Date;
}

export interface Allocation {
  invoiceId: string;
  amount: number;
}

/**
 * Kullanici fatura secmediyse: vadesi en yakin/gecmis olandan baslayarak
 * kapatir; vadesiz faturalar sonra, fatura tarihine gore. Artan tutar avans.
 */
export function autoAllocate(
  amount: number,
  open: OpenInvoice[],
): Allocation[] {
  const ordered = [...open].sort((a, b) => {
    if (a.dueDate && b.dueDate)
      return a.dueDate.getTime() - b.dueDate.getTime();
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return a.issueDate.getTime() - b.issueDate.getTime();
  });

  const result: Allocation[] = [];
  let left = amount;
  for (const invoice of ordered) {
    if (left <= 0) break;
    const share = Math.min(left, invoice.remaining);
    if (share > 0) {
      result.push({ invoiceId: invoice.invoiceId, amount: share });
      left -= share;
    }
  }
  return result;
}
