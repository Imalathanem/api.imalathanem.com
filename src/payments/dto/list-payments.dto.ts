import { IsDateString, IsIn, IsMongoId, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';
import { PAYMENT_DIRECTIONS, PaymentDirection } from '../types/payment.types';

export class ListPaymentsDto extends PaginationQueryDto {
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsMongoId() accountId?: string;
  @IsOptional() @IsIn(PAYMENT_DIRECTIONS) direction?: PaymentDirection;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
