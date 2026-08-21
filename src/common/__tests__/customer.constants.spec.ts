import {
  applyTransactionDelta,
  customerTone,
} from '../customer/customer.constants';

describe('applyTransactionDelta', () => {
  it('fatura bakiyeyi artirir (alacak dogar)', () => {
    expect(applyTransactionDelta(0, 'fatura', 1000)).toBe(1000);
  });

  it('tahsilat bakiyeyi azaltir', () => {
    expect(applyTransactionDelta(1000, 'tahsilat', 400)).toBe(600);
  });

  it('odeme bakiyeyi artirir (borc kapanir)', () => {
    expect(applyTransactionDelta(-500, 'odeme', 500)).toBe(0);
  });

  it('tahsilat bakiyeyi negatife dusurebilir', () => {
    expect(applyTransactionDelta(100, 'tahsilat', 300)).toBe(-200);
  });
});

describe('customerTone', () => {
  it.each([
    [1, 'alacakli'],
    [0, 'dengede'],
    [-1, 'borclu'],
  ])('bakiye %p -> %p', (balance, expected) => {
    expect(customerTone(balance)).toBe(expected);
  });
});
