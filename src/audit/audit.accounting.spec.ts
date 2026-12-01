import { AuditInterceptor } from './audit.interceptor';

describe('AuditInterceptor muhasebe eylemleri', () => {
  const interceptor = new AuditInterceptor(
    {} as never,
    {} as never,
  ) as unknown as { resolveAction(method: string, url: string): string | null };

  it.each([
    ['POST', '/invoices/abc/issue', 'status'],
    ['POST', '/invoices/abc/cancel', 'status'],
    ['POST', '/payments/abc/allocate', 'update'],
    ['POST', '/cash-accounts/abc/archive', 'update'],
    ['POST', '/cash-accounts/transfers', 'movement'],
    ['POST', '/payments', 'create'],
  ])('%s %s -> %s', (method, url, expected) => {
    expect(interceptor.resolveAction(method, url)).toBe(expected);
  });
});
