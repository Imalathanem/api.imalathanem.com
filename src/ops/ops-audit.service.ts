import { Injectable, Logger } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';

export const OPS_AUDIT_COLLECTION = 'ops_audit_logs';

export type OpsAuditAction =
  | 'login'
  | 'login_failed'
  | 'user_status'
  | 'user_delete'
  | 'organization_status';

export interface OpsAuditDocument {
  _id: ObjectId;
  at: Date;
  action: OpsAuditAction;
  targetType: 'session' | 'user' | 'organization';
  targetId: string | null;
  summary: string;
  ip: string;
}

/**
 * Ops işlemlerinin kaydı. Firmaya bağlı audit_logs kullanılamaz (firma ve
 * kullanıcı zorunlu); silme sonrası da iz kalması için ayrı koleksiyon.
 */
@Injectable()
export class OpsAuditService {
  private readonly logger = new Logger(OpsAuditService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<OpsAuditDocument>(OPS_AUDIT_COLLECTION);
  }

  /** Kayıt hatası asıl işlemi bozmaz; loglanır. */
  async record(input: Omit<OpsAuditDocument, '_id' | 'at'>): Promise<void> {
    try {
      await this.collection().insertOne({
        _id: new ObjectId(),
        at: new Date(),
        ...input,
      });
    } catch (error) {
      this.logger.error('Ops işlem kaydı yazılamadı', error as Error);
    }
  }

  async list(before?: string) {
    const pageSize = 50;
    const rows = await this.collection()
      .find(before ? { _id: { $lt: new ObjectId(before) } } : {})
      .sort({ _id: -1 })
      .limit(pageSize + 1)
      .toArray();
    const items = rows.slice(0, pageSize);
    return {
      items: items.map(({ _id, ...rest }) => ({
        id: _id.toHexString(),
        ...rest,
      })),
      nextCursor:
        rows.length > pageSize ? items[pageSize - 1]._id.toHexString() : null,
    };
  }
}
