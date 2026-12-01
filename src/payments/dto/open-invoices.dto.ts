import { IsIn, IsMongoId } from 'class-validator';
import { PAYMENT_DIRECTIONS, PaymentDirection } from '../types/payment.types';

export class OpenInvoicesDto {
  @IsMongoId()
  customerId!: string;

  @IsIn(PAYMENT_DIRECTIONS)
  direction!: PaymentDirection;
}
