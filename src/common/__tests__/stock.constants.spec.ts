import { stockTone } from '../stock/stock.constants';

describe('stockTone', () => {
  it('miktar 0 veya altiysa tukendi', () => {
    expect(stockTone(0, 10)).toBe('tukendi');
    expect(stockTone(-5, 10)).toBe('tukendi');
  });

  it('miktar kritik seviyeye esitse kritik', () => {
    expect(stockTone(10, 10)).toBe('kritik');
  });

  it('miktar kritik seviyenin altindaysa kritik', () => {
    expect(stockTone(3, 10)).toBe('kritik');
  });

  it('miktar kritik seviyenin ustundeyse yeterli', () => {
    expect(stockTone(11, 10)).toBe('yeterli');
  });

  it('kritik seviye 0 iken pozitif miktar yeterli sayilir', () => {
    expect(stockTone(1, 0)).toBe('yeterli');
  });
});
