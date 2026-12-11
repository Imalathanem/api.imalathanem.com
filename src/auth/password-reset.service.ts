import { SmsService } from '../sms/sms.service';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import { ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { MailService } from '../mail/mail.service';
import { SessionsService } from '../sessions/sessions.service';
import { UsersService } from '../users/users.service';

export const PASSWORD_RESETS_COLLECTION = 'password_resets';
export const RATE_LIMITS_COLLECTION = 'rate_limits';

/** Baglanti suresi; kisa tutulur, e-posta kutusu ele gecse bile pencere dar. */
export const RESET_TTL_MS = 30 * 60 * 1000;

/** Bir hesaba saatte gonderilecek en fazla e-posta (kutuyu doldurmasin). */
export const MAX_RESETS_PER_HOUR = 3;

const HOUR_MS = 60 * 60 * 1000;
const INVALID_LINK = 'Bağlantı geçersiz veya süresi dolmuş. Yeniden isteyin.';

interface PasswordResetDocument {
  _id: ObjectId;
  userId: ObjectId;
  /** Tokenin kendisi saklanmaz; SHA-256 ozeti. */
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
}

@Injectable()
export class PasswordResetService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly usersService: UsersService,
    private readonly sessionsService: SessionsService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
    private readonly smsService: SmsService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<PasswordResetDocument>(PASSWORD_RESETS_COLLECTION);
  }

  /**
   * Kayitli ve aktif hesaba sifirlama baglantisi gonderir. Hesap yoksa
   * sessizce doner: cagiran taraf her durumda ayni yaniti verir.
   */
  async request(identity: ForgotPasswordDto): Promise<void> {
    const user = await this.usersService.findLoginUser(identity);

    if (!user?.passwordHash || user.status === 'disabled') {
      return;
    }

    if (!(await this.takeHourlySlot(user._id))) {
      return;
    }

    const now = new Date();
    // Yalnizca en son baglanti gecerli olsun.
    await this.collection().updateMany(
      { userId: user._id, usedAt: null },
      { $set: { usedAt: now } },
    );

    const token = randomBytes(32).toString('base64url');
    await this.collection().insertOne({
      _id: new ObjectId(),
      userId: user._id,
      tokenHash: this.hash(token),
      createdAt: now,
      expiresAt: new Date(now.getTime() + RESET_TTL_MS),
      usedAt: null,
    });

    const panelUrl = (
      this.configService.get<string>('PANEL_URL') ?? 'http://localhost:5173'
    ).replace(/\/+$/, '');
    const link = `${panelUrl}/sifre-sifirla?token=${token}`;

    if (identity.phone && user.verifiedPhone) {
      await this.smsService.send(
        user.verifiedPhone,
        `İmalathanem şifre sıfırlama bağlantınız 30 dakika geçerlidir. ${link}`,
      );
      return;
    }

    if (!user.email) return;
    await this.mailService.send({
      to: user.email,
      subject: 'İmalathanem şifre sıfırlama',
      text: [
        `Merhaba ${user.name},`,
        '',
        'Şifrenizi sıfırlamak için aşağıdaki bağlantıyı açın. Bağlantı 30 dakika geçerlidir ve bir kez kullanılabilir.',
        '',
        link,
        '',
        'Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez.',
        '',
        'İmalathanem',
      ].join('\n'),
      html: `
        <p>Merhaba ${this.escape(user.name)},</p>
        <p>Şifrenizi sıfırlamak için aşağıdaki düğmeye tıklayın. Bağlantı <strong>30 dakika</strong> geçerlidir ve bir kez kullanılabilir.</p>
        <p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#c2410c;color:#fff;border-radius:6px;text-decoration:none">Şifremi sıfırla</a></p>
        <p style="color:#666;font-size:13px">Düğme çalışmazsa bu adresi tarayıcınıza yapıştırın:<br>${link}</p>
        <p style="color:#666;font-size:13px">Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez.</p>
      `,
    });
  }

  /**
   * Token tek kullanimliktir: dogrulama ve kullanildi isareti tek atomik
   * islemde. Yeni sifreyle birlikte tum oturumlar kapanir, giris kilidi kalkar.
   */
  async reset(token: string, newPassword: string): Promise<void> {
    const now = new Date();
    const entry = await this.collection().findOneAndUpdate(
      { tokenHash: this.hash(token), usedAt: null, expiresAt: { $gt: now } },
      { $set: { usedAt: now } },
    );

    if (!entry) {
      throw new BadRequestException(INVALID_LINK);
    }

    const user = await this.usersService.findById(entry.userId);

    if (user.status === 'disabled') {
      throw new BadRequestException(INVALID_LINK);
    }

    await this.usersService.setPassword(user._id, newPassword);
    await this.sessionsService.revokeAll(user._id, undefined, 'password');
  }

  /**
   * Saatlik sayac tek atomik $inc ile artar: es zamanli istekler sinari
   * asamaz. Pencere sabit saat dilimidir; sayac belgesi TTL ile silinir.
   */
  private async takeHourlySlot(userId: ObjectId): Promise<boolean> {
    const hour = Math.floor(Date.now() / HOUR_MS);
    const counter = await this.databaseService
      .getCatalogDb()
      .collection<{ _id: string; count: number; expiresAt: Date }>(
        RATE_LIMITS_COLLECTION,
      )
      .findOneAndUpdate(
        { _id: `password-reset:${userId.toHexString()}:${hour}` },
        {
          $inc: { count: 1 },
          $setOnInsert: { expiresAt: new Date((hour + 2) * HOUR_MS) },
        },
        { upsert: true, returnDocument: 'after' },
      );

    return (counter?.count ?? 0) <= MAX_RESETS_PER_HOUR;
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private escape(value: string): string {
    return value.replace(
      /[&<>"']/g,
      (char) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[char] ?? char,
    );
  }
}
