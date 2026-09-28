import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ObjectId } from 'mongodb';
import { SessionsService } from '../sessions/sessions.service';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
export const NOTIFICATIONS_FETCH = Symbol('NOTIFICATIONS_FETCH');

/** Expo tek istekte en fazla 100 mesaj kabul eder. */
const BATCH_SIZE = 100;

export interface PushMessage {
  title: string;
  body: string;
  /** Uygulamada dokununca acilacak yol vb. (ornek: { url: '/is-emirleri/..' }). */
  data?: Record<string, unknown>;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  details?: { error?: string };
}

/**
 * Mobil cihazlara bildirim. Yalnizca acik oturumlarin anahtarlarina gider.
 * Hicbir zaman firlatmaz: bildirim gidemedi diye is emri kaydi dusmesin.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly sessionsService: SessionsService,
    private readonly configService: ConfigService,
    @Optional()
    @Inject(NOTIFICATIONS_FETCH)
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async sendToUsers(userIds: ObjectId[], message: PushMessage): Promise<void> {
    try {
      const recipients = await this.sessionsService.activePushTokens(userIds);
      const tokens = [...new Set(recipients.map((row) => row.token))];

      for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
        await this.sendBatch(tokens.slice(i, i + BATCH_SIZE), message);
      }
    } catch (error) {
      this.logger.error('Bildirim gönderilemedi', error as Error);
    }
  }

  private async sendBatch(tokens: string[], message: PushMessage) {
    const accessToken = this.configService.get<string>('EXPO_ACCESS_TOKEN');
    const response = await this.fetchFn(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(
        tokens.map((to) => ({
          to,
          title: message.title,
          body: message.body,
          data: message.data ?? {},
          sound: 'default',
        })),
      ),
    });

    if (!response.ok) {
      this.logger.warn(`Expo Push yanıtı: ${response.status}`);
      return;
    }

    const payload = (await response.json()) as { data?: ExpoTicket[] };
    const invalid = (payload.data ?? [])
      .map((ticket, index) =>
        ticket.status === 'error' &&
        ticket.details?.error === 'DeviceNotRegistered'
          ? tokens[index]
          : null,
      )
      .filter((token): token is string => token !== null);

    // Uygulama silinmis ya da izin geri alinmis: bir daha denenmesin.
    await this.sessionsService.removePushTokens(invalid);
  }
}
