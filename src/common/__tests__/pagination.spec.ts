import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  paginate,
  resolvePagination,
} from '../pagination/pagination';

describe('resolvePagination', () => {
  it('varsayilan degerleri uygular', () => {
    expect(resolvePagination({})).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      skip: 0,
    });
  });

  it('skip degerini sayfa ve boyuttan hesaplar', () => {
    expect(resolvePagination({ page: 3, pageSize: 10 }).skip).toBe(20);
  });

  it('sayfa numarasini 1 altina dusurmez', () => {
    expect(resolvePagination({ page: 0 }).page).toBe(1);
    expect(resolvePagination({ page: -5 }).page).toBe(1);
  });

  it('sayfa boyutunu ust sinirda kirpar', () => {
    expect(resolvePagination({ pageSize: 5000 }).pageSize).toBe(MAX_PAGE_SIZE);
  });
});

describe('paginate', () => {
  it('zarfi kurar', () => {
    const result = paginate(
      ['a', 'b'],
      7,
      resolvePagination({ page: 2, pageSize: 2 }),
    );
    expect(result).toEqual({
      items: ['a', 'b'],
      total: 7,
      page: 2,
      pageSize: 2,
    });
  });
});
