import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { MongoServerError, ObjectId } from 'mongodb';
import {
  AccessSubject,
  expandPermissions,
  Permission,
} from '../common/access/permissions';
import { RolesService } from './roles.service';
import {
  getAvailableRoles,
  MemberRole,
} from '../common/process/process.constants';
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
} from './types/user.types';
import {
  ForgotPasswordDto,
  normalizeMobilePhone,
} from '../auth/dto/forgot-password.dto';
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
    private readonly rolesService: RolesService,
  ) {}

  async create(input: CreateUserInput): Promise<UserDocument> {
    const email = input.email?.trim().toLowerCase();
    const existingUser = email && (await this.findByEmail(email));

    if (existingUser) {
      throw new ConflictException('Bu e-posta adresi zaten kayıtlı');
    }

    const now = new Date();
    const user: UserDocument = {
      _id: new ObjectId(),
      organizationId: input.organizationId,
      ...(email && { email }),
      ...(input.passwordHash && { passwordHash: input.passwordHash }),
      name: input.name.trim(),
      ...(input.phone && { phone: input.phone.trim() }),
      role: input.role,
      ...(input.roleId && { roleId: input.roleId }),
      status: 'active',
      termsAcceptedAt: input.termsAcceptedAt ?? null,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await this.databaseService
        .getCatalogDb()
        .collection<UserDocument>(USERS_COLLECTION)
        .insertOne(user);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new ConflictException('Bu e-posta adresi zaten kayıtlı');
      }
      throw error;
    }

    return user;
  }

  async createMember(
    organizationId: ObjectId,
    dto: CreateMemberDto,
  ): Promise<UserDocument> {
    const assignment = await this.resolveMemberRole(organizationId, dto);

    return this.create({
      organizationId,
      email: dto.email,
      name: dto.name,
      phone: dto.phone,
      ...assignment,
    });
  }

  private async resolveMemberRole(
    organizationId: ObjectId,
    input: { role?: MemberRole; roleId?: string },
  ): Promise<{ role: UserRole; roleId?: ObjectId }> {
    if ((input.role === undefined) === (input.roleId === undefined)) {
      throw new BadRequestException('Bir rol seçin');
    }
    const organization =
      await this.organizationsService.findById(organizationId);
    if (!organization.processSteps?.length) {
      throw new BadRequestException(
        'Önce imalat süreci adımlarını yapılandırmalısınız',
      );
    }
    if (input.roleId !== undefined) {
      const roleId = new ObjectId(input.roleId);
      if (!(await this.rolesService.find(organizationId, roleId))) {
        throw new NotFoundException('Rol bulunamadı');
      }
      return { role: 'custom', roleId };
    }
    if (
      !input.role ||
      !getAvailableRoles(organization.processSteps).includes(input.role)
    ) {
      throw new BadRequestException(
        'Bu rol seçili süreç adımları için uygun değil',
      );
    }
    return { role: input.role };
  }

  async resolveAccess(user: UserDocument): Promise<
    | {
        roleName: string;
        permissions: Permission[];
      }
    | undefined
  > {
    if (user.role !== 'custom' || !user.roleId) return undefined;
    const role = await this.rolesService.find(user.organizationId, user.roleId);
    if (!role) return undefined;
    return {
      roleName: role.name,
      permissions: expandPermissions(role.selectedPermissions),
    };
  }

  async requireAccess(user: UserDocument) {
    if (user.role !== 'custom') return undefined;
    const access = await this.resolveAccess(user);
    if (!access) throw new UnauthorizedException('Rol erişimi bulunamadı');
    return access;
  }

  async accessSubject(user: UserDocument): Promise<AccessSubject> {
    return { role: user.role, ...(await this.resolveAccess(user)) };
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

  async findLoginUser(
    identity: ForgotPasswordDto,
  ): Promise<UserDocument | null> {
    if (identity.email !== undefined && identity.phone !== undefined) {
      throw new BadRequestException('E-posta veya telefon numarası girin');
    }

    if (identity.phone) {
      return this.databaseService
        .getCatalogDb()
        .collection<UserDocument>(USERS_COLLECTION)
        .findOne({ verifiedPhone: normalizeMobilePhone(identity.phone) });
    }

    const user = identity.email ? await this.findByEmail(identity.email) : null;
    return user?.verifiedInvitationChannel === 'sms' ? null : user;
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

    const changesRole = dto.role !== undefined || dto.roleId !== undefined;
    if (user.role === 'owner' && changesRole) {
      throw new ForbiddenException('Sahip rolü değiştirilemez');
    }
    if (
      user.role === 'owner' &&
      dto.status === 'disabled' &&
      user._id.equals(actorUserId)
    ) {
      throw new ForbiddenException(
        'Kendi hesabınızı devre dışı bırakamazsınız',
      );
    }

    const assignment = changesRole
      ? await this.resolveMemberRole(organizationId, dto)
      : undefined;
    const update: Partial<
      Pick<UserDocument, 'role' | 'roleId' | 'status' | 'updatedAt'>
    > = {
      updatedAt: new Date(),
      ...assignment,
    };

    if (dto.status !== undefined) {
      update.status = dto.status;
    }

    const result = await this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .findOneAndUpdate(
        { _id: userId, organizationId },
        {
          $set: update,
          ...(((assignment && !assignment.roleId) ||
            dto.status === 'disabled') && {
            $unset: {
              ...(assignment && !assignment.roleId && { roleId: '' }),
              ...(dto.status === 'disabled' && { invitation: '' }),
            },
          }),
        },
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

  /**
   * Platform operasyonu icin firmadan bagimsiz durum degisikligi. Pasife
   * alinan kullanicinin daveti silinir ve acik oturumlari hemen duser.
   * Firma sahibi pasife alinamaz: firmada aktif sahip kalmazdi; firma askiya
   * alinmali.
   */
  async setStatus(
    userId: ObjectId,
    status: UserDocument['status'],
  ): Promise<UserDocument> {
    const user = await this.findById(userId);
    if (user.role === 'owner' && status === 'disabled') {
      throw new ConflictException(
        'Firma sahibi pasife alınamaz; firmayı askıya alın',
      );
    }

    await this.databaseService
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION)
      .updateOne(
        { _id: userId },
        {
          $set: { status, updatedAt: new Date() },
          ...(status === 'disabled' && { $unset: { invitation: '' } }),
        },
      );

    if (status === 'disabled') {
      await this.sessionsService.revokeAll(userId, undefined, 'disabled');
    }

    return { ...user, status };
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

    if (!user.passwordHash) {
      throw new BadRequestException(
        'Üye ilk şifresini davet bağlantısıyla belirlemeli',
      );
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

  toResponse(
    user: UserDocument,
    access?: Awaited<ReturnType<UsersService['resolveAccess']>>,
  ): UserResponse {
    return {
      id: user._id.toHexString(),
      name: user.name,
      email: user.email ?? '',
      phone: user.phone ?? '',
      invitationPending: !user.passwordHash,
      role: user.role,
      ...(user.roleId && { roleId: user.roleId.toHexString() }),
      ...access,
      status: user.status,
      organizationId: user.organizationId.toHexString(),
    };
  }
}
