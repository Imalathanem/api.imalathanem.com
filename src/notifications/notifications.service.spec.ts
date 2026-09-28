import { ConfigService } from '@nestjs/config';
import { ObjectId } from 'mongodb';
import { SessionsService } from '../sessions/sessions.service';
import { EXPO_PUSH_URL, NotificationsService } from './notifications.service';

/**
 * Expo Push API taklit edilir: toplu gonderim, gecersiz token temizligi ve
 * hatada servisin cagiran tarafi (is emri kaydi vb.) dusurmemesi.
 */
describe('NotificationsService', () => {
  const userId = new ObjectId();

  const setup = (
    tokens: string[],
    respond: (messages: Array<{ to: string }>) => unknown = (messages) => ({
      data: messages.map(() => ({ status: 'ok' })),
    }),
  ) => {
    const sessions = {
      activePushTokens: jest
        .fn()
        .mockResolvedValue(tokens.map((token) => ({ token, userId }))),
      removePushTokens: jest.fn().mockResolvedValue(undefined),
    };
    const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
      const messages = JSON.parse(init.body as string) as Array<{
        to: string;
      }>;
      return {
        ok: true,
        json: async () => respond(messages),
      } as Response;
    });
    const service = new NotificationsService(
      sessions as unknown as SessionsService,
      new ConfigService({}),
      fetchMock as unknown as typeof fetch,
    );
    return { service, sessions, fetchMock };
  };

  const message = { title: 'Yeni iş', body: 'Size bir iş atandı' };

  it('token yoksa istek atmaz', async () => {
    const { service, fetchMock } = setup([]);

    await service.sendToUsers([userId], message);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('100 den fazla tokeni gruplara boler', async () => {
    const tokens = Array.from(
      { length: 150 },
      (_, i) => `ExponentPushToken[t${i}]`,
    );
    const { service, fetchMock } = setup(tokens);

    await service.sendToUsers([userId], message);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(EXPO_PUSH_URL);
    const sizes = fetchMock.mock.calls.map(
      (call) => (JSON.parse(call[1].body as string) as unknown[]).length,
    );
    expect(sizes).toEqual([100, 50]);
  });

  it('mesaj icerigini ve veriyi iletir', async () => {
    const { service, fetchMock } = setup(['ExponentPushToken[a]']);

    await service.sendToUsers([userId], {
      ...message,
      data: { url: '/is-emirleri/1' },
    });

    const [sent] = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(sent).toMatchObject({
      to: 'ExponentPushToken[a]',
      title: 'Yeni iş',
      body: 'Size bir iş atandı',
      data: { url: '/is-emirleri/1' },
      sound: 'default',
    });
  });

  it('DeviceNotRegistered donen tokeni siler', async () => {
    const { service, sessions } = setup(
      ['ExponentPushToken[iyi]', 'ExponentPushToken[silinmis]'],
      () => ({
        data: [
          { status: 'ok' },
          { status: 'error', details: { error: 'DeviceNotRegistered' } },
        ],
      }),
    );

    await service.sendToUsers([userId], message);

    expect(sessions.removePushTokens).toHaveBeenCalledWith([
      'ExponentPushToken[silinmis]',
    ]);
  });

  it('ag hatasinda firlatmaz', async () => {
    const { service, fetchMock } = setup(['ExponentPushToken[a]']);
    fetchMock.mockRejectedValueOnce(new Error('ag yok'));

    await expect(
      service.sendToUsers([userId], message),
    ).resolves.toBeUndefined();
  });
});
