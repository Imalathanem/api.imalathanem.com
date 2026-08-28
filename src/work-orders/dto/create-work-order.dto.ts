import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  WORK_ORDER_UNITS,
  WorkOrderUnit,
} from '../../common/work-order/work-order.constants';

export class CreateWorkOrderDto {
  /**
   * İşin kısa başlığı. Panel açılışta soruyor ama DTO'da zorunlu değil:
   * alan sonradan eklendi, başlıksız POST atan eski istemciler kırılmasın.
   */
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'Başlık en fazla 200 karakter' })
  title?: string;

  /** Cari karttan seçilen müşteri. Verilirse unvan karttan alınır. */
  @IsOptional()
  @IsMongoId({ message: 'Geçersiz müşteri' })
  customerId?: string;

  /** customerId verilmediğinde zorunlu: serbest metin müşteri adı. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  customerName?: string;

  /** Stok kartindan secilen urun. Verilirse ad karttan alinir. */
  @IsOptional()
  @IsMongoId({ message: 'Geçersiz ürün' })
  productId?: string;

  /**
   * Serbest metin urun adi. Acilista urun de bilinmeyebilir: is emri yalnizca
   * musteri ile acilir, urun sonraki adimlarda girilir.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Ürün adı boş olamaz' })
  @MaxLength(200)
  productName?: string;

  /**
   * Miktar ve birim acilista bilinmeyebilir; is emri acildiktan sonra
   * duzenleme ekranindan girilir. Verilmezse kayitta null durur.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Miktar sayı olmalıdır' })
  @Min(0.0001, { message: 'Miktar 0’dan büyük olmalı' })
  quantity?: number;

  @IsOptional()
  @IsIn(WORK_ORDER_UNITS, { message: 'Geçersiz birim' })
  unit?: WorkOrderUnit;

  /** Termin acilista bilinmeyebilir; verilmezse kayitta null durur. */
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
