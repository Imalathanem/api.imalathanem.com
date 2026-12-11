import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SmsService {
  constructor(private readonly config: ConfigService) {}

  async send(phone: string, text: string): Promise<void> {
    const user = this.config.get<string>('NETGSM_USERCODE')?.trim();
    const password = this.config.get<string>('NETGSM_PASSWORD')?.trim();
    const header = this.config.get<string>('NETGSM_MSGHEADER')?.trim();
    if (!user || !password || !header) {
      throw new Error('Netgsm ayarları eksik');
    }

    const response = await fetch('https://api.netgsm.com.tr/sms/rest/v2/send', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        msgheader: header,
        messages: [{ msg: text, no: phone.slice(-10) }],
        encoding: 'TR',
        iysfilter: '0',
      }),
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (!response.ok || String((await response.json()).code) !== '00') {
      throw new Error('Netgsm SMS gönderimini kabul etmedi');
    }
  }
}
