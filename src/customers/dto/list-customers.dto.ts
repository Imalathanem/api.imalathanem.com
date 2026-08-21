import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import {
  CUSTOMER_SORTS,
  CUSTOMER_TONES,
  CUSTOMER_TYPES,
  CustomerSort,
  CustomerTone,
  CustomerType,
} from '../../common/customer/customer.constants';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';

export class ListCustomersDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn([...CUSTOMER_TONES, 'hepsi'], { message: 'Geçersiz bakiye filtresi' })
  tone?: CustomerTone | 'hepsi';

  @IsOptional()
  @IsIn([...CUSTOMER_TYPES, 'hepsi'], { message: 'Geçersiz tip filtresi' })
  type?: CustomerType | 'hepsi';

  @IsOptional()
  @IsIn(CUSTOMER_SORTS, { message: 'Geçersiz sıralama' })
  sort?: CustomerSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit tam sayı olmalıdır' })
  @Min(1)
  @Max(200)
  limit?: number;
}
