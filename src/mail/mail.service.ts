import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * SMTP ile e-posta. SMTP_HOST yoksa servis "yapilandirilmamis" kalir:
 * gelistirmede ileti loga yazilir (baglanti tiklanabilsin), production'da
 * hata loglanir. Uygulamanin geri kalani calismaya devam eder.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null;
  private readonly from: string;
  private readonly isProduction: boolean;

  constructor(configService: ConfigService) {
    const host = configService.get<string>('SMTP_HOST');
    const port = Number(configService.get<string>('SMTP_PORT') ?? 587);
    const user = configService.get<string>('SMTP_USER');
    const pass = configService.get<string>('SMTP_PASS');

    this.isProduction = configService.get<string>('NODE_ENV') === 'production';
    this.from =
      configService.get<string>('MAIL_FROM') ??
      'İmalathanem <no-reply@imalathanem.com>';

    this.transporter = host
      ? createTransport({
          host,
          port,
          // 465 dogrudan TLS; 587 STARTTLS ile sifrelenir.
          secure: port === 465,
          requireTLS: port !== 465,
          auth: user ? { user, pass } : undefined,
        })
      : null;

    if (!this.transporter) {
      this.logger.warn(
        'SMTP yapılandırılmadı; e-postalar gönderilmeyecek. .env içine SMTP_* değerlerini ekleyin.',
      );
    }
  }

  isConfigured(): boolean {
    return this.transporter !== null;
  }

  async send(message: MailMessage): Promise<void> {
    if (!this.transporter) {
      if (this.isProduction) {
        this.logger.error(
          `SMTP yok, e-posta gönderilemedi: "${message.subject}"`,
        );
      } else {
        this.logger.log(
          `[e-posta, gönderilmedi] ${message.to} · ${message.subject}\n${message.text}`,
        );
      }
      return;
    }

    await this.transporter.sendMail({ from: this.from, ...message });
  }
}
