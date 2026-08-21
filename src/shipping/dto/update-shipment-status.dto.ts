import { IsIn } from 'class-validator';
import {
  SHIPMENT_STATUSES,
  ShipmentStatus,
} from '../../common/shipping/shipping.constants';

export class UpdateShipmentStatusDto {
  @IsIn(SHIPMENT_STATUSES, { message: 'Geçersiz durum' })
  status!: ShipmentStatus;
}
