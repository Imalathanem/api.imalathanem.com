import { IsIn } from 'class-validator';
import {
  PRODUCTION_STATUSES,
  ProductionStatus,
} from '../../common/production/production.constants';

export class UpdateProductionStatusDto {
  @IsIn(PRODUCTION_STATUSES, { message: 'Geçersiz durum' })
  status!: ProductionStatus;
}
