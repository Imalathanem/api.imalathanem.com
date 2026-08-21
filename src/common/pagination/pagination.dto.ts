import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { MAX_PAGE_SIZE } from './pagination';

/** Liste DTO'lari bunu genisletir; sayfalama alanlari tek yerde tanimli. */
export class PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Sayfa tam sayı olmalıdır' })
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Sayfa boyutu tam sayı olmalıdır' })
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number;
}
