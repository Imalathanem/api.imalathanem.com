import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  WORK_ORDER_UNITS,
  WorkOrderUnit,
} from '../../common/work-order/work-order.constants';

export class UpdateWorkOrderDto {
  /** Baslik acilista girildi ama sonradan duzeltilebilmeli. */
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'Başlık en fazla 200 karakter' })
  title?: string;

  /** Cari karttan secilen musteri; bos string bagi koparir. */
  @IsOptional()
  @IsMongoId({ message: 'Geçersiz müşteri' })
  customerId?: string;

  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Müşteri adı en az 2 karakter olmalı' })
  @MaxLength(200)
  customerName?: string;

  /** Stok karti degistirilebilir; birim yeni urunun birimleri arasinda olmali. */
  @IsOptional()
  @IsMongoId({ message: 'Geçersiz ürün' })
  productId?: string;

  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Ürün adı en az 2 karakter olmalı' })
  @MaxLength(200)
  productName?: string;

  /** null gonderilirse miktar temizlenir: henuz belli degil demektir. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Miktar sayı olmalıdır' })
  @Min(0.0001, { message: 'Miktar 0’dan büyük olmalı' })
  quantity?: number | null;

  @IsOptional()
  @IsIn(WORK_ORDER_UNITS, { message: 'Geçersiz birim' })
  unit?: WorkOrderUnit | null;

  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir termin tarihi girin' })
  dueDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  assigneeName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
