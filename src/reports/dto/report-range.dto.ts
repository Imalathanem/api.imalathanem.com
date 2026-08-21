import { IsDateString, IsOptional } from 'class-validator';

export class ReportRangeDto {
  /** Verilmezse son 12 ay. */
  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir başlangıç tarihi girin' })
  from?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir bitiş tarihi girin' })
  to?: string;
}
