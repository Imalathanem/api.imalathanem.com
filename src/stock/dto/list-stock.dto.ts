import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import {
  STOCK_SORTS,
  STOCK_TONES,
  StockSort,
  StockTone,
} from '../../common/stock/stock.constants';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';

export class ListStockDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn([...STOCK_TONES, 'hepsi'], { message: 'Geçersiz stok durumu filtresi' })
  tone?: StockTone | 'hepsi';

  @IsOptional()
  @IsIn(STOCK_SORTS, { message: 'Geçersiz sıralama' })
  sort?: StockSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit tam sayı olmalıdır' })
  @Min(1)
  @Max(200)
  limit?: number;
}
