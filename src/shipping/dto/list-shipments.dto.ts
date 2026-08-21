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
  SHIPMENT_SORTS,
  SHIPMENT_STATUSES,
  ShipmentSort,
  ShipmentStatus,
} from '../../common/shipping/shipping.constants';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';

export class ListShipmentsDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn([...SHIPMENT_STATUSES, 'hepsi'], { message: 'Geçersiz durum filtresi' })
  status?: ShipmentStatus | 'hepsi';

  @IsOptional()
  @IsMongoId({ message: 'Geçersiz müşteri' })
  customerId?: string;

  @IsOptional()
  @IsMongoId({ message: 'Geçersiz iş emri' })
  workOrderId?: string;

  @IsOptional()
  @IsIn(SHIPMENT_SORTS, { message: 'Geçersiz sıralama' })
  sort?: ShipmentSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit tam sayı olmalıdır' })
  @Min(1)
  @Max(200)
  limit?: number;
}
