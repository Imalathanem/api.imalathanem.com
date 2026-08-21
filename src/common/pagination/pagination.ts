export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** Tum liste uclarinin ortak yanit zarfi. */
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PaginationInput {
  page?: number;
  pageSize?: number;
}

export interface ResolvedPagination {
  page: number;
  pageSize: number;
  skip: number;
}

export function resolvePagination(input: PaginationInput): ResolvedPagination {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, input.pageSize ?? DEFAULT_PAGE_SIZE),
  );

  return { page, pageSize, skip: (page - 1) * pageSize };
}

export function paginate<T>(
  items: T[],
  total: number,
  pagination: ResolvedPagination,
): PaginatedResponse<T> {
  return {
    items,
    total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  };
}
