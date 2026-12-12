import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { ORGANIZATIONS_COLLECTION } from '../organizations/documents/organization.document';
import { SESSIONS_COLLECTION } from '../sessions/documents/session.document';
import { USERS_COLLECTION } from '../users/documents/user.document';
import { UserDocument } from '../users/types/user.types';
import { UsersService } from '../users/users.service';
import { OpsAuditService } from './ops-audit.service';

const PAGE_SIZE = 50;
const ONLINE_WINDOW_MS = 15 * 60 * 1000;

export interface ListOpsUsersQuery {
  search: string;
  status?: 'active' | 'disabled';
  role?: string;
  organizationId?: string;
  before?: string;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

@Injectable()
export class OpsUsersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly usersService: UsersService,
    private readonly audit: OpsAuditService,
  ) {}

  private db() {
    return this.databaseService.getCatalogDb();
  }

  async list(query: ListOpsUsersQuery) {
    const pattern = escapeRegex(query.search);
    const match: Record<string, unknown> = {
      ...(query.before && { _id: { $lt: new ObjectId(query.before) } }),
      ...(query.status && { status: query.status }),
      ...(query.role && { role: query.role }),
      ...(query.organizationId && {
        organizationId: new ObjectId(query.organizationId),
      }),
      ...(pattern && {
        $or: [
          { name: { $regex: pattern, $options: 'i' } },
          { email: { $regex: pattern, $options: 'i' } },
          { phone: { $regex: pattern, $options: 'i' } },
        ],
      }),
    };

    const rows = await this.db()
      .collection<UserDocument>(USERS_COLLECTION)
      .aggregate<{
        _id: ObjectId;
        name: string;
        email?: string;
        phone?: string;
        role: string;
        status: string;
        createdAt: Date;
        invitation?: unknown;
        organizationId: ObjectId;
        organizationName?: string;
        lastSeenAt?: Date;
        activeSessions: number;
      }>([
        { $match: match },
        { $sort: { _id: -1 } },
        { $limit: PAGE_SIZE + 1 },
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
          $lookup: {
            from: SESSIONS_COLLECTION,
            let: { userId: '$_id' },
            pipeline: [
              { $match: { $expr: { $eq: ['$userId', '$$userId'] } } },
              {
                $group: {
                  _id: null,
                  lastSeenAt: { $max: '$lastUsedAt' },
                  activeSessions: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $eq: ['$revokedAt', null] },
                            { $gt: ['$expiresAt', '$$NOW'] },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
            ],
            as: 'sessionStats',
          },
        },
        {
          $project: {
            name: 1,
            email: 1,
            phone: 1,
            role: 1,
            status: 1,
            createdAt: 1,
            invitation: 1,
            organizationId: 1,
            organizationName: { $first: '$organization.name' },
            lastSeenAt: { $first: '$sessionStats.lastSeenAt' },
            activeSessions: {
              $ifNull: [{ $first: '$sessionStats.activeSessions' }, 0],
            },
          },
        },
      ])
      .toArray();

    const items = rows.slice(0, PAGE_SIZE);
    return {
      items: items.map((row) => ({
        id: row._id.toHexString(),
        name: row.name,
        email: row.email ?? null,
        phone: row.phone ?? null,
        role: row.role,
        status: row.status,
        invitationPending: Boolean(row.invitation),
        createdAt: row.createdAt,
        organizationId: row.organizationId.toHexString(),
        organizationName: row.organizationName ?? null,
        lastSeenAt: row.lastSeenAt ?? null,
        activeSessions: row.activeSessions,
        online:
          row.lastSeenAt !== undefined &&
          row.activeSessions > 0 &&
          Date.now() - row.lastSeenAt.getTime() < ONLINE_WINDOW_MS,
      })),
      nextCursor:
        rows.length > PAGE_SIZE ? items[PAGE_SIZE - 1]._id.toHexString() : null,
    };
  }

  async setStatus(
    userId: ObjectId,
    status: 'active' | 'disabled',
    ip: string,
  ): Promise<void> {
    const user = await this.usersService.setStatus(userId, status);
    await this.audit.record({
      action: 'user_status',
      targetType: 'user',
      targetId: userId.toHexString(),
      summary: `${user.name}: ${status === 'disabled' ? 'pasife alındı' : 'aktifleştirildi'}`,
      ip,
    });
  }

  async deletionPlan(userId: ObjectId) {
    const user = await this.usersService.findById(userId);
    const db = this.db();
    const byUser = { createdBy: userId.toHexString() };
    const [sessions, pushTokens, workOrders, invoices, auditEntries] =
      await Promise.all([
        db.collection(SESSIONS_COLLECTION).countDocuments({ userId }),
        db
          .collection(SESSIONS_COLLECTION)
          .countDocuments({ userId, pushToken: { $type: 'string' } }),
        db.collection('work_orders').countDocuments(byUser),
        db.collection('invoices').countDocuments(byUser),
        db.collection('audit_logs').countDocuments({ actorUserId: userId }),
      ]);

    return {
      id: userId.toHexString(),
      name: user.name,
      email: user.email ?? null,
      isOwner: user.role === 'owner',
      confirmWith: user.email ?? user.name,
      willDelete: { sessions, pushTokens },
      kept: { workOrders, invoices, auditEntries },
    };
  }

  /** Kullanıcı ve ona ait oturum/sıfırlama kayıtları tek transaction'da silinir. */
  async remove(userId: ObjectId, confirm: string, ip: string): Promise<void> {
    const user = await this.usersService.findById(userId);
    if (user.role === 'owner') {
      throw new ConflictException(
        'Firma sahibi silinemez; önce firmayı askıya alın',
      );
    }
    if (confirm.trim() !== (user.email ?? user.name)) {
      throw new BadRequestException('Onay metni eşleşmiyor');
    }

    await this.databaseService.withTransaction(async (session) => {
      const db = this.db();
      await db
        .collection(SESSIONS_COLLECTION)
        .deleteMany({ userId }, { session });
      await db
        .collection('password_resets')
        .deleteMany({ userId }, { session });
      const result = await db
        .collection<UserDocument>(USERS_COLLECTION)
        .deleteOne({ _id: userId }, { session });
      if (result.deletedCount === 0) {
        throw new NotFoundException('Kullanıcı bulunamadı');
      }
    });

    await this.audit.record({
      action: 'user_delete',
      targetType: 'user',
      targetId: userId.toHexString(),
      summary: `${user.name} (${user.email ?? user.phone ?? 'kimliksiz'}) silindi`,
      ip,
    });
  }
}
