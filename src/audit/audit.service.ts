import { Injectable, Logger } from '@nestjs/common';
import { Filter, ObjectId } from 'mongodb';
import { resolvePagination } from '../common/pagination/pagination';
import { DatabaseService } from '../database/database.service';
import { AUDIT_LOGS_COLLECTION } from './documents/audit.document';
import {
  AuditDocument,
  AuditListFilters,
  AuditResponse,
  RecordAuditInput,
} from './types/audit.types';

/** Kayda hic girmemesi gereken alanlar. */
const REDACTED_KEYS = ['password', 'refreshToken', 'accessToken', 'token'];

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<AuditDocument>(AUDIT_LOGS_COLLECTION);
  }

  /**
   * Denetim kaydi asla ana islemi bozmaz: hata yutulur, loglanir.
   * Kaydin dusmemesi is emrinin acilmamasindan iyidir.
   */
  async record(input: RecordAuditInput): Promise<void> {
    try {
      await this.collection().insertOne({
        _id: new ObjectId(),
        organizationId: input.organizationId,
        at: new Date(),
        actorUserId: input.actorUserId,
        actorName: input.actorName,
        actorRole: input.actorRole,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId,
        entityCode: input.entityCode,
        summary: input.summary,
        payload: input.payload,
      });
    } catch (error) {
      this.logger.error('Denetim kaydi yazilamadi', error as Error);
    }
  }

  async list(
    organizationId: ObjectId,
    filters: AuditListFilters = {},
  ): Promise<{ docs: AuditDocument[]; total: number }> {
    const query: Filter<AuditDocument> = { organizationId };

    if (filters.entity) {
      query.entity = filters.entity;
    }
    if (filters.entityId) {
      query.entityId = filters.entityId;
    }
    if (filters.action) {
      query.action = filters.action;
    }
    if (filters.actorUserId) {
      query.actorUserId = filters.actorUserId;
    }
    if (filters.from || filters.to) {
      query.at = {
        ...(filters.from ? { $gte: filters.from } : {}),
        ...(filters.to ? { $lte: filters.to } : {}),
      };
    }

    const pagination = resolvePagination(filters);
    const total = await this.collection().countDocuments(query);

    const docs = await this.collection()
      .find(query)
      .sort({ at: -1 })
      .skip(pagination.skip)
      .limit(pagination.pageSize)
      .toArray();

    return { docs, total };
  }

  toResponse(doc: AuditDocument): AuditResponse {
    return {
      id: doc._id.toHexString(),
      at: doc.at.toISOString(),
      actorName: doc.actorName,
      actorRole: doc.actorRole,
      action: doc.action,
      entity: doc.entity,
      entityId: doc.entityId?.toHexString() ?? null,
      entityCode: doc.entityCode,
      summary: doc.summary,
      payload: doc.payload,
    };
  }

  /** Sifre benzeri alanlari cikarir; kalan govdeyi kayda uygun hale getirir. */
  static sanitizePayload(body: unknown): Record<string, unknown> | null {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return null;
    }

    const entries = Object.entries(body as Record<string, unknown>).filter(
      ([key]) => !REDACTED_KEYS.includes(key),
    );

    return entries.length > 0 ? Object.fromEntries(entries) : null;
  }
}
