import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsMongoId, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  AuditAction,
  AuditEntity,
} from '../types/audit.types';

export class ListAuditDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(AUDIT_ENTITIES, { message: 'Geçersiz kayıt türü' })
  entity?: AuditEntity;

  @IsOptional()
  @IsMongoId({ message: 'Geçersiz kayıt' })
  entityId?: string;

  @IsOptional()
  @IsIn(AUDIT_ACTIONS, { message: 'Geçersiz işlem' })
  action?: AuditAction;

  @IsOptional()
  @IsMongoId({ message: 'Geçersiz kullanıcı' })
  actorUserId?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir başlangıç tarihi girin' })
  @Type(() => String)
  from?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Geçerli bir bitiş tarihi girin' })
  @Type(() => String)
  to?: string;
}
