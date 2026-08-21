import { IsIn } from 'class-validator';
import {
  WORK_ORDER_STATUSES,
  WorkOrderStatus,
} from '../../common/work-order/work-order.constants';

export class UpdateWorkOrderStatusDto {
  @IsIn(WORK_ORDER_STATUSES, { message: 'Geçersiz durum' })
  status!: WorkOrderStatus;
}
