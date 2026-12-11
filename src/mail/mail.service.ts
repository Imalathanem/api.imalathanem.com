import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly apiKey: string | undefined;
  private readonly from: string;
  private readonly isProduction: boolean;

  constructor(configService: ConfigService) {
    this.apiKey = configService.get<string>('RESEND_API_KEY')?.trim();
    this.from =
      configService.get<string>('MAIL_FROM')?.trim() ||
      'İmalathanem <no-reply@imalathanem.com>';
    this.isProduction = configService.get<string>('NODE_ENV') === 'production';

    if (!this.apiKey) {
      this.logger.warn(
        'RESEND_API_KEY tanımlanmadı. E-postalar gönderilmeyecek.',
      );
    }
  }

  async send(message: MailMessage, requireDelivery = false): Promise<void> {
    if (!this.apiKey) {
      if (this.isProduction || requireDelivery) {
        throw new Error('RESEND_API_KEY tanımlanmadı.');
      }

      this.logger.log(
        `[e-posta, gönderilmedi] ${message.to} · ${message.subject}\n${message.text}`,
      );
      return;
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...message, from: this.from, to: [message.to] }),
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });

    await response.body?.cancel();

    if (!response.ok) {
      throw new Error(
        `Resend e-postayı kabul etmedi (HTTP ${response.status}).`,
      );
    }
  }
}
