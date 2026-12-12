import { Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { AUDIT_LOGS_COLLECTION } from '../audit/documents/audit.document';
import { DatabaseService } from '../database/database.service';
import { ORGANIZATIONS_COLLECTION } from '../organizations/documents/organization.document';
import { SESSIONS_COLLECTION } from '../sessions/documents/session.document';
import { USERS_COLLECTION } from '../users/documents/user.document';

const ONLINE_WINDOW_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVITY_PAGE_SIZE = 50;
const COUNTED_COLLECTIONS = [
  'organizations',
  'users',
  'customers',
  'work_orders',
  'invoices',
  'payments',
  'stock_items',
  'files',
  'audit_logs',
  'sessions',
];

/** Kaba cihaz/tarayıcı özeti; tam ayrıştırıcı gerekmiyor. */
export function describeUserAgent(userAgent: string): string {
  const platform = /iPhone|iPad/.test(userAgent)
    ? 'iOS'
    : /Android/.test(userAgent)
      ? 'Android'
      : /Windows/.test(userAgent)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : null;
  const client = /Expo|okhttp|CFNetwork/.test(userAgent)
    ? 'Mobil uygulama'
    : /Edg\//.test(userAgent)
      ? 'Edge'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Firefox\//.test(userAgent)
          ? 'Firefox'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : null;
  return [client, platform].filter(Boolean).join(' · ') || 'Bilinmiyor';
}

@Injectable()
export class OpsInsightsService {
  constructor(private readonly databaseService: DatabaseService) {}

  private db() {
    return this.databaseService.getCatalogDb();
  }

  private async dailyCounts(collection: string, since: Date) {
    const rows = await this.db()
      .collection(collection)
      .aggregate<{ _id: string; count: number }>([
        { $match: { createdAt: { $gte: since } } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: '$createdAt',
                timezone: 'Europe/Istanbul',
              },
            },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray();
    return new Map(rows.map((row) => [row._id, row.count]));
  }

  async overview() {
    const db = this.db();
    const now = Date.now();
    const since = new Date(now - 30 * DAY_MS);

    const [
      orgsTotal,
      orgsDisabled,
      usersActive,
      usersDisabled,
      usersInvited,
      logins24h,
      online,
      orgDaily,
      userDaily,
    ] = await Promise.all([
      db.collection(ORGANIZATIONS_COLLECTION).countDocuments(),
      db
        .collection(ORGANIZATIONS_COLLECTION)
        .countDocuments({ status: 'disabled' }),
      db.collection(USERS_COLLECTION).countDocuments({ status: 'active' }),
      db.collection(USERS_COLLECTION).countDocuments({ status: 'disabled' }),
      db
        .collection(USERS_COLLECTION)
        .countDocuments({ invitation: { $exists: true } }),
      db.collection(SESSIONS_COLLECTION).countDocuments({
        createdAt: { $gte: new Date(now - DAY_MS) },
      }),
      this.onlineUserIds().then((ids) => ids.length),
      this.dailyCounts(ORGANIZATIONS_COLLECTION, since),
      this.dailyCounts(USERS_COLLECTION, since),
    ]);

    const days = Array.from({ length: 30 }, (_, index) => {
      const date = new Date(now - (29 - index) * DAY_MS);
      const key = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul',
      }).format(date);
      return {
        date: key,
        organizations: orgDaily.get(key) ?? 0,
        users: userDaily.get(key) ?? 0,
      };
    });

    return {
      organizations: {
        total: orgsTotal,
        active: orgsTotal - orgsDisabled,
        disabled: orgsDisabled,
      },
      users: {
        active: usersActive,
        disabled: usersDisabled,
        invitationPending: usersInvited,
      },
      logins24h,
      online,
      days,
    };
  }

  private async onlineUserIds(): Promise<ObjectId[]> {
    const now = new Date();
    return this.db()
      .collection(SESSIONS_COLLECTION)
      .distinct('userId', {
        revokedAt: null,
        expiresAt: { $gt: now },
        lastUsedAt: { $gte: new Date(now.getTime() - ONLINE_WINDOW_MS) },
      });
  }

  async system() {
    const db = this.db();
    const started = performance.now();
    await db.command({ ping: 1 });
    const pingMs = Math.round(performance.now() - started);

    const [stats, counts] = await Promise.all([
      db.command({ dbStats: 1 }) as Promise<{
        dataSize: number;
        storageSize: number;
        collections: number;
      }>,
      Promise.all(
        COUNTED_COLLECTIONS.map(async (name) => ({
          name,
          count: await db.collection(name).estimatedDocumentCount(),
        })),
      ),
    ]);
    const memory = process.memoryUsage();

    return {
      api: {
        version: process.env.npm_package_version ?? null,
        node: process.version,
        uptimeSeconds: Math.round(process.uptime()),
        memoryMb: {
          rss: Math.round(memory.rss / 1048576),
          heapUsed: Math.round(memory.heapUsed / 1048576),
        },
      },
      database: {
        pingMs,
        dataSizeMb: Math.round(stats.dataSize / 1048576),
        storageSizeMb: Math.round(stats.storageSize / 1048576),
        collections: stats.collections,
        counts,
      },
    };
  }

  /** Son 15 dakikada kullanılmış, açık oturumlar. */
  async live() {
    const now = new Date();
    const rows = await this.db()
      .collection(SESSIONS_COLLECTION)
      .aggregate<{
        _id: ObjectId;
        userAgent: string;
        ip: string;
        lastUsedAt: Date;
        createdAt: Date;
        user?: { _id: ObjectId; name: string; role: string };
        organization?: { _id: ObjectId; name: string };
      }>([
        {
          $match: {
            revokedAt: null,
            expiresAt: { $gt: now },
            lastUsedAt: { $gte: new Date(now.getTime() - ONLINE_WINDOW_MS) },
          },
        },
        { $sort: { lastUsedAt: -1 } },
        { $limit: 200 },
        {
          $lookup: {
            from: USERS_COLLECTION,
            localField: 'userId',
            foreignField: '_id',
            pipeline: [{ $project: { name: 1, role: 1 } }],
            as: 'user',
          },
        },
        {
          $lookup: {
            from: ORGANIZATIONS_COLLECTION,
            localField: 'organizationId',
            foreignField: '_id',
            pipeline: [{ $project: { name: 1 } }],
            as: 'organization',
          },
        },
        {
          $set: {
            user: { $first: '$user' },
            organization: { $first: '$organization' },
          },
        },
      ])
      .toArray();

    return {
      items: rows.map((row) => ({
        sessionId: row._id.toHexString(),
        userId: row.user?._id.toHexString() ?? null,
        userName: row.user?.name ?? 'Silinmiş kullanıcı',
        role: row.user?.role ?? null,
        organizationId: row.organization?._id.toHexString() ?? null,
        organizationName: row.organization?.name ?? null,
        device: describeUserAgent(row.userAgent),
        ip: row.ip,
        lastUsedAt: row.lastUsedAt,
        signedInAt: row.createdAt,
      })),
    };
  }

  /** Tüm firmalardaki iş akışı: firma içi denetim kaydının birleşik görünümü. */
  async activity(filters: {
    organizationId?: string;
    entity?: string;
    before?: string;
  }) {
    const rows = await this.db()
      .collection(AUDIT_LOGS_COLLECTION)
      .aggregate<{
        _id: ObjectId;
        at: Date;
        actorName: string;
        actorRole: string;
        action: string;
        entity: string;
        entityCode?: string;
        summary: string;
        organizationId: ObjectId;
        organizationName?: string;
      }>([
        {
          $match: {
            ...(filters.before && {
              _id: { $lt: new ObjectId(filters.before) },
            }),
            ...(filters.entity && { entity: filters.entity }),
            ...(filters.organizationId && {
              organizationId: new ObjectId(filters.organizationId),
            }),
          },
        },
        { $sort: { _id: -1 } },
        { $limit: ACTIVITY_PAGE_SIZE + 1 },
        {
          $lookup: {
            from: ORGANIZATIONS_COLLECTION,
            localField: 'organizationId',
            foreignField: '_id',
            pipeline: [{ $project: { name: 1 } }],
            as: 'organization',
          },
        },
        {
          $project: {
            at: 1,
            actorName: 1,
            actorRole: 1,
            action: 1,
            entity: 1,
            entityCode: 1,
            summary: 1,
            organizationId: 1,
            organizationName: { $first: '$organization.name' },
          },
        },
      ])
      .toArray();

    const items = rows.slice(0, ACTIVITY_PAGE_SIZE);
    return {
      items: items.map((row) => ({
        id: row._id.toHexString(),
        at: row.at,
        actorName: row.actorName,
        actorRole: row.actorRole,
        action: row.action,
        entity: row.entity,
        entityCode: row.entityCode ?? null,
        summary: row.summary,
        organizationId: row.organizationId.toHexString(),
        organizationName: row.organizationName ?? null,
      })),
      nextCursor:
        rows.length > ACTIVITY_PAGE_SIZE
          ? items[ACTIVITY_PAGE_SIZE - 1]._id.toHexString()
          : null,
    };
  }
}
