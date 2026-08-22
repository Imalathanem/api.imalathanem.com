import { IsIn } from 'class-validator';
import {
  QUOTE_STATUSES,
  QuoteStatus,
} from '../../common/work-order/work-order.constants';

export class DecideQuoteDto {
  @IsIn(QUOTE_STATUSES, { message: 'Geçersiz teklif durumu' })
  status!: QuoteStatus;
}
