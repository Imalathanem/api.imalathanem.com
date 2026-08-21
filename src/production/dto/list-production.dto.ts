import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  PRODUCTION_SORTS,
  PRODUCTION_STATUSES,
  ProductionSort,
  ProductionStatus,
} from '../../common/production/production.constants';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';

export class ListProductionDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn([...PRODUCTION_STATUSES, 'hepsi'], {
    message: 'Geçersiz durum filtresi',
  })
  status?: ProductionStatus | 'hepsi';

  @IsOptional()
  @IsMongoId({ message: 'Geçersiz iş emri' })
  workOrderId?: string;

  @IsOptional()
  @IsIn(PRODUCTION_SORTS, { message: 'Geçersiz sıralama' })
  sort?: ProductionSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit tam sayı olmalıdır' })
  @Min(1)
  @Max(200)
  limit?: number;
}
