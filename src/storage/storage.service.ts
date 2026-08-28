import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListBucketsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'stream';

export interface StorageObjectHead {
  size: number;
  contentType: string | null;
}

/**
 * Cloudflare R2, S3 uyumlu API konusur; AWS SDK'si oldugu gibi calisir.
 * Kimlik bilgileri yoksa servis "yapilandirilmamis" durumda kalir ve
 * dosya uclari 503 doner — uygulamanin geri kalani calismaya devam eder.
 *
 * Tarayici R2'ye hic konusmaz: yukleme ve indirme Nest uzerinden akar.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client | null;
  private readonly bucket: string | null;

  constructor(private readonly configService: ConfigService) {
    const accountId = this.configService.get<string>('R2_ACCOUNT_ID');
    const accessKeyId = this.configService.get<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = this.configService.get<string>(
      'R2_SECRET_ACCESS_KEY',
    );
    const bucket = this.configService.get<string>('R2_BUCKET');

    this.bucket = bucket ?? null;

    if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
      this.client = null;
      this.logger.warn(
        'R2 yapılandırılmadı; dosya uçları devre dışı. .env içine R2_* değerlerini ekleyin.',
      );
      return;
    }

    this.client = new S3Client({
      // R2 tek bolgeli; "auto" imza icin yeterli.
      region: 'auto',
      endpoint:
        this.configService.get<string>('R2_ENDPOINT') ??
        `https://${accountId}.r2.cloudflarestorage.com`,
      // R2 sanal-host stilini desteklemez; bucket adi yolda gitmeli.
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  isConfigured(): boolean {
    return this.client !== null && this.bucket !== null;
  }

  private require(): { client: S3Client; bucket: string } {
    if (!this.client || !this.bucket) {
      throw new ServiceUnavailableException(
        'Dosya depolama yapılandırılmamış. Yöneticinizle görüşün.',
      );
    }

    return { client: this.client, bucket: this.bucket };
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const { client, bucket } = this.require();
    console.log('bucket', bucket);
    console.log('bucket-list:', await client.send(new ListBucketsCommand({})));
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getStream(key: string): Promise<Readable | null> {
    const { client, bucket } = this.require();

    try {
      const result = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );

      if (!result.Body) {
        return null;
      }

      return result.Body as Readable;
    } catch {
      return null;
    }
  }

  /** Yukleme sonrasi gercek boyutu kaynagindan okur. */
  async head(key: string): Promise<StorageObjectHead | null> {
    const { client, bucket } = this.require();

    try {
      const result = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );

      return {
        size: result.ContentLength ?? 0,
        contentType: result.ContentType ?? null,
      };
    } catch {
      return null;
    }
  }

  async remove(key: string): Promise<void> {
    const { client, bucket } = this.require();

    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch (error) {
      // Nesne zaten yoksa kayit silme akisini durdurmaya gerek yok.
      this.logger.warn(`R2 nesnesi silinemedi: ${key}`, error as Error);
    }
  }
}
