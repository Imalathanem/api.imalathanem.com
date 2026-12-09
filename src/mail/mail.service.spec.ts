import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';

describe('MailService', () => {
  const message = {
    to: 'uye@example.com',
    subject: 'Şifre sıfırlama',
    text: 'Bağlantıyı açın.',
    html: '<p>Bağlantıyı açın.</p>',
  };
  const from = 'İmalathanem <no-reply@imalathanem.com>';
  const config = new ConfigService({
    RESEND_API_KEY: 'test-key',
    MAIL_FROM: from,
    NODE_ENV: 'production',
  });

  afterEach(() => jest.restoreAllMocks());

  it('sends both message formats to Resend with the configured sender', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{"id":"email-id"}', { status: 200 }));

    await new MailService(config).send(message);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-key',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...message, from, to: [message.to] }),
      }),
    );
  });

  it('reports a rejection without exposing the provider response body', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('provider details', { status: 403 }));

    await expect(new MailService(config).send(message)).rejects.toThrow(
      /^Resend e-postayı kabul etmedi \(HTTP 403\)\.$/,
    );
  });
});
