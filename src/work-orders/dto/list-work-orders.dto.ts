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
  WORK_ORDER_SORTS,
  WORK_ORDER_STATUSES,
  WorkOrderSort,
  WorkOrderStatus,
} from '../../common/work-order/work-order.constants';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';

export class ListWorkOrdersDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  /** Belirli bir carinin iş emirleri. */
  @IsOptional()
  @IsMongoId({ message: 'Geçersiz müşteri' })
  customerId?: string;

  @IsOptional()
  @IsIn([...WORK_ORDER_STATUSES, 'hepsi'], {
    message: 'Geçersiz durum filtresi',
  })
  status?: WorkOrderStatus | 'hepsi';

  @IsOptional()
  @IsIn(WORK_ORDER_SORTS, { message: 'Geçersiz sıralama' })
  sort?: WorkOrderSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit tam sayı olmalıdır' })
  @Min(1)
  @Max(200)
  limit?: number;
}
