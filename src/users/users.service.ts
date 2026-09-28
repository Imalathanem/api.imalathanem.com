import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { getAvailableRoles } from '../common/process/process.constants';
import { DatabaseService } from '../database/database.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { SessionsService } from '../sessions/sessions.service';
import { USERS_COLLECTION } from './documents/user.document';
import { CreateMemberDto } from './dto/create-member.dto';
import { UpdateMemberDto } from './dto/update-member.dto';
import {
  CreateUserInput,
  UserDocument,
  UserResponse,
  UserRole,
  UserStatus,
} from './types/user.types';
import { hashPassword } from '../auth/password-hash';

/** Kilitten once izin verilen ardisik hatali giris sayisi. */
export const MAX_FAILED_LOGINS = 5;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;

@Injectable()
export class UsersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly organizationsService: OrganizationsService,
    private readonly sessionsService: SessionsService,
  ) {}

  async create(input: CreateUserInput): Promise<UserDocument> {
    const email = input.email.trim().toLowerCase();
    const existingUser = await this.findByEmail(email);

    if (existingUser) {
      throw new ConflictException('Bu e-posta adresi zaten kayıtlı');
    }

    const now = new Date();
    const user: UserDocument = {
      _id: new ObjectId(),
      organizationId: input.organizationId,
      email,
      passwordHash: input.passwordHash,
      name: input.name.trim(),
      phone: input.phone.trim(),
      role: input.role,
      status: 'active',
      termsAcceptedAt: input.termsAcceptedAt ?? null,
      createdAt: now,
      updatedAt: now,
    };

    await this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .insertOne(user);

    return user;
  }

  async createMember(
    organizationId: ObjectId,
    dto: CreateMemberDto,
  ): Promise<UserDocument> {
    const organization =
      await this.organizationsService.findById(organizationId);
    const availableRoles = getAvailableRoles(organization.processSteps);

    if (!organization.processSteps || organization.processSteps.length === 0) {
      throw new BadRequestException(
        'Önce imalat süreci adımlarını yapılandırmalısınız',
      );
    }

    if (!availableRoles.includes(dto.role)) {
      throw new BadRequestException(
        'Bu rol seçili süreç adımları için uygun değil',
      );
    }

    const passwordHash = await hashPassword(dto.password);

    return this.create({
      organizationId,
      email: dto.email,
      passwordHash,
      name: dto.name,
      phone: dto.phone,
      role: dto.role,
    });
  }

  async findByOrganization(organizationId: ObjectId): Promise<UserDocument[]> {
    return this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .find({ organizationId })
      .sort({ createdAt: 1 })
      .toArray();
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .findOne({ email: email.trim().toLowerCase() });
  }

  async findById(id: ObjectId): Promise<UserDocument> {
    const user = await this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .findOne({ _id: id });

    if (!user) {
      throw new NotFoundException('Kullanıcı bulunamadı');
    }

    return user;
  }

  async updateMember(
    organizationId: ObjectId,
    userId: ObjectId,
    actorUserId: ObjectId,
    dto: UpdateMemberDto,
  ): Promise<UserDocument> {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('Güncellenecek alan belirtilmedi');
    }

    const user = await this.findById(userId);

    if (!user.organizationId.equals(organizationId)) {
      throw new NotFoundException('Kullanıcı bulunamadı');
    }

    if (user.role === 'owner') {
      if (dto.role !== undefined) {
        throw new ForbiddenException('Sahip rolü değiştirilemez');
      }

      if (dto.status === 'disabled' && user._id.equals(actorUserId)) {
        throw new ForbiddenException(
          'Kendi hesabınızı devre dışı bırakamazsınız',
        );
      }
    }

    if (dto.role !== undefined) {
      const organization =
        await this.organizationsService.findById(organizationId);
      const availableRoles = getAvailableRoles(organization.processSteps);

      if (!availableRoles.includes(dto.role)) {
        throw new BadRequestException(
          'Bu rol seçili süreç adımları için uygun değil',
        );
      }

      if (user.role === 'owner') {
        throw new ForbiddenException('Sahip rolü değiştirilemez');
      }
    }

    const update: Partial<{
      role: UserRole;
      status: UserStatus;
      updatedAt: Date;
    }> = {
      updatedAt: new Date(),
    };

    if (dto.role !== undefined) {
      update.role = dto.role;
    }

    if (dto.status !== undefined) {
      update.status = dto.status;
    }

    const result = await this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .findOneAndUpdate(
        { _id: userId },
        { $set: update },
        { returnDocument: 'after' },
      );

    if (!result) {
      throw new NotFoundException('Kullanıcı bulunamadı');
    }

    // Pasife alinan uye acik cihazlarinda da hemen duser.
    if (dto.status === 'disabled') {
      await this.sessionsService.revokeAll(userId, undefined, 'disabled');
    }

    return result;
  }

  /** Yeni sifre; hatali deneme sayaci ve kilit de temizlenir. */
  async setPassword(userId: ObjectId, password: string): Promise<void> {
    const passwordHash = await hashPassword(password);

    await this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .updateOne(
        { _id: userId },
        {
          $set: {
            passwordHash,
            failedLoginCount: 0,
            lockedUntil: null,
            updatedAt: new Date(),
          },
        },
      );
  }

  /**
   * Sahip, sifresini unutan uyeye yeni sifre verir (e-posta gerekmez).
   * Uyenin acik oturumlari kapanir; yeni sifreyle tekrar girer.
   */
  async resetMemberPassword(
    organizationId: ObjectId,
    userId: ObjectId,
    actorUserId: ObjectId,
    password: string,
  ): Promise<void> {
    if (userId.equals(actorUserId)) {
      throw new BadRequestException(
        'Kendi şifrenizi Güvenlik sayfasından değiştirin',
      );
    }

    const user = await this.findById(userId);

    if (!user.organizationId.equals(organizationId)) {
      throw new NotFoundException('Kullanıcı bulunamadı');
    }

    await this.setPassword(userId, password);
    await this.sessionsService.revokeAll(userId, undefined, 'password');
  }

  /**
   * Sayac tek bir pipeline guncellemesiyle artar; paralel denemeler
   * birbirini ezmez. Esige ulasinca hesap kilitlenir ve sayac sifirlanir.
   */
  async recordFailedLogin(userId: ObjectId): Promise<void> {
    const next = { $add: [{ $ifNull: ['$failedLoginCount', 0] }, 1] };
    const reached = { $gte: [next, MAX_FAILED_LOGINS] };

    await this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .updateOne({ _id: userId }, [
        {
          $set: {
            lockedUntil: {
              $cond: [
                reached,
                { $add: ['$$NOW', LOGIN_LOCK_MS] },
                { $ifNull: ['$lockedUntil', null] },
              ],
            },
            failedLoginCount: { $cond: [reached, 0, next] },
          },
        },
      ]);
  }

  async resetFailedLogins(userId: ObjectId): Promise<void> {
    await this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .updateOne(
        { _id: userId },
        { $set: { failedLoginCount: 0, lockedUntil: null } },
      );
  }

  toResponse(user: UserDocument): UserResponse {
    return {
      id: user._id.toHexString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      organizationId: user.organizationId.toHexString(),
    };
  }
}
