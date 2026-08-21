import {
  nextProductionStatus,
  progressForProductionStatus,
} from '../production/production.constants';
import { nextShipmentStatus } from '../shipping/shipping.constants';
import {
  nextWorkOrderStatus,
  progressForStatus,
} from '../work-order/work-order.constants';

describe('is emri durum akisi', () => {
  it('sirayla ilerler', () => {
    expect(nextWorkOrderStatus('bekliyor')).toBe('uretimde');
    expect(nextWorkOrderStatus('uretimde')).toBe('sevkiyatta');
    expect(nextWorkOrderStatus('sevkiyatta')).toBe('tamamlandi');
  });

  it('son durumdan sonrasi yok', () => {
    expect(nextWorkOrderStatus('tamamlandi')).toBeNull();
  });

  it('ilerleme yuzdesi geri gitmez', () => {
    expect(progressForStatus('uretimde', 90)).toBe(90);
    expect(progressForStatus('uretimde', 10)).toBe(40);
    expect(progressForStatus('tamamlandi', 10)).toBe(100);
  });
});

describe('uretim durum akisi', () => {
  it('sirayla ilerler', () => {
    expect(nextProductionStatus('kuyrukta')).toBe('uretimde');
    expect(nextProductionStatus('uretimde')).toBe('kalite');
    expect(nextProductionStatus('kalite')).toBe('tamamlandi');
    expect(nextProductionStatus('tamamlandi')).toBeNull();
  });

  it('tamamlandi her zaman 100', () => {
    expect(progressForProductionStatus('tamamlandi', 0)).toBe(100);
  });
});

describe('sevkiyat durum akisi', () => {
  it('sirayla ilerler', () => {
    expect(nextShipmentStatus('hazirlaniyor')).toBe('yolda');
    expect(nextShipmentStatus('yolda')).toBe('teslim');
    expect(nextShipmentStatus('teslim')).toBeNull();
  });
});
