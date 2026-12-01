import {
  IsDateString,
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  INVOICE_DIRECTIONS,
  INVOICE_STATUSES,
  InvoiceDirection,
  InvoiceStatus,
  PaymentStatus,
} from '../../common/invoice/invoice.constants';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';

export class ListInvoicesDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(INVOICE_DIRECTIONS)
  direction?: InvoiceDirection;

  @IsOptional()
  @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus;

  @IsOptional()
  @IsMongoId()
  customerId?: string;

  @IsOptional()
  @IsMongoId()
  workOrderId?: string;

  @IsOptional()
  @IsIn(['odenmedi', 'kismi', 'odendi', 'gecikmis'])
  paymentStatus?: PaymentStatus | 'gecikmis';

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
