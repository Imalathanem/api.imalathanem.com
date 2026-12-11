import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { MongoServerError, ObjectId } from 'mongodb';
import {
  MOBILE_PHONE,
  normalizeMobilePhone,
} from '../auth/dto/forgot-password.dto';
import { hashPassword } from '../auth/password-hash';
import { DatabaseService } from '../database/database.service';
import { MailService } from '../mail/mail.service';
import { SmsService } from '../sms/sms.service';
import { USERS_COLLECTION } from './documents/user.document';
import { InviteMemberDto } from './dto/invite-member.dto';
import { UserDocument } from './types/user.types';

const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
const INVALID_INVITATION =
  'Davet bağlantısı geçersiz veya süresi dolmuş. Yeni bir davet isteyin.';

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class MemberInvitationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly sms: SmsService,
  ) {}

  private get users() {
    return this.database
      .getCatalogDb()
      .collection<UserDocument>(USERS_COLLECTION);
  }

  async send(
    organizationId: ObjectId,
    id: ObjectId,
    dto: InviteMemberDto,
  ): Promise<void> {
    const member = await this.users.findOne({ _id: id, organizationId });
    if (!member) throw new NotFoundException('Kullanıcı bulunamadı');
    if (member.passwordHash || member.status !== 'active') {
      throw new ConflictException('Bu üyeye davet gönderilemez');
    }

    const email = dto.channel === 'email';
    const contact = email ? 'email' : 'phone';
    const raw = (dto.destination ?? member[contact] ?? '').trim();
    if (email ? !isEmail(raw) : !MOBILE_PHONE.test(raw)) {
      throw new BadRequestException(
        email
          ? 'Geçerli bir e-posta adresi girin'
          : 'Geçerli bir cep telefonu numarası girin',
      );
    }
    const destination = email ? raw.toLowerCase() : normalizeMobilePhone(raw);
    if (!email && (await this.users.findOne({ verifiedPhone: destination }))) {
      throw new ConflictException(
        'Bu telefon numarası zaten giriş için kullanılıyor',
      );
    }

    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    const invitation = {
      tokenHash: tokenHash(token),
      channel: dto.channel,
      destination,
      expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
    };
    try {
      const result = await this.users.updateOne(
        {
          _id: id,
          organizationId,
          status: 'active',
          passwordHash: { $exists: false },
        },
        { $set: { [contact]: destination, invitation, updatedAt: now } },
      );
      if (!result.matchedCount)
        throw new ConflictException('Bu üyeye davet gönderilemez');
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new ConflictException('Bu e-posta adresi zaten kullanılıyor');
      }
      throw error;
    }

    const panelUrl = (
      this.config.get<string>('PANEL_URL') ?? 'http://localhost:5173'
    ).replace(/\/+$/, '');
    const link = `${panelUrl}/davet?token=${token}`;
    const message = `İmalathanem davetinizi kabul edip şifrenizi belirleyin. Bağlantı 24 saat geçerlidir. ${link}`;
    try {
      if (email) {
        await this.mail.send(
          {
            to: destination,
            subject: 'İmalathanem ekip daveti',
            text: message,
            html: `<p>İmalathanem davetinizi kabul edip şifrenizi belirleyin.</p><p><a href="${link}">Daveti kabul et</a></p><p>Bağlantı 24 saat geçerlidir.</p>`,
          },
          true,
        );
      } else {
        await this.sms.send(destination, message);
      }
    } catch {
      const undelivered = {
        _id: id,
        'invitation.tokenHash': invitation.tokenHash,
      };
      await this.users.updateOne(undelivered, { $unset: { invitation: '' } });
      throw new ServiceUnavailableException(
        'Davet gönderilemedi. Lütfen tekrar deneyin.',
      );
    }
  }

  async accept(token: string, newPassword: string): Promise<void> {
    const filter = {
      'invitation.tokenHash': tokenHash(token),
      'invitation.expiresAt': { $gt: new Date() },
      status: 'active' as const,
      passwordHash: { $exists: false },
    };
    const member = await this.users.findOne(filter);
    if (!member?.invitation) throw new BadRequestException(INVALID_INVITATION);

    const { channel, destination } = member.invitation;
    const passwordHash = await hashPassword(newPassword);
    try {
      const now = new Date();
      const currentInvitation = {
        ...filter,
        _id: member._id,
        'invitation.expiresAt': { $gt: now },
      };
      const result = await this.users.updateOne(currentInvitation, {
        $set: {
          passwordHash,
          verifiedInvitationChannel: channel,
          ...(channel === 'sms' && { verifiedPhone: destination }),
          updatedAt: now,
        },
        $unset: { invitation: '' },
      });
      if (!result.matchedCount)
        throw new BadRequestException(INVALID_INVITATION);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new ConflictException(
          'Bu telefon numarası zaten giriş için kullanılıyor. Yeni bir davet isteyin.',
        );
      }
      throw error;
    }
  }
}
