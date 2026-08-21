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
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/** Yukleme baglantisi kisa omurlu olmali: tarayici hemen kullanip biraksin. */
export const UPLOAD_URL_TTL_SECONDS = 300;
export const DOWNLOAD_URL_TTL_SECONDS = 900;

export interface StorageObjectHead {
  size: number;
  contentType: string | null;
}

/**
 * Cloudflare R2, S3 uyumlu API konusur; AWS SDK'si oldugu gibi calisir.
 * Kimlik bilgileri yoksa servis "yapilandirilmamis" durumda kalir ve
 * dosya uclari 503 doner — uygulamanin geri kalani calismaya devam eder.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client | null;
  private readonly bucket: string | null;
  private readonly publicBaseUrl: string | null;

  constructor(private readonly configService: ConfigService) {
    const accountId = this.configService.get<string>('R2_ACCOUNT_ID');
    const accessKeyId = this.configService.get<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = this.configService.get<string>(
      'R2_SECRET_ACCESS_KEY',
    );
    const bucket = this.configService.get<string>('R2_BUCKET');

    this.bucket = bucket ?? null;
    this.publicBaseUrl =
      this.configService.get<string>('R2_PUBLIC_BASE_URL') ?? null;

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

  /** Tarayici dosyayi dogrudan R2'ye yukler; API dosya trafigini tasimaz. */
  async createUploadUrl(key: string, contentType: string): Promise<string> {
    const { client, bucket } = this.require();

    return getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
      }),
      { expiresIn: UPLOAD_URL_TTL_SECONDS },
    );
  }

  async createDownloadUrl(key: string, fileName: string): Promise<string> {
    const { client, bucket } = this.require();

    return getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: `attachment; filename="${encodeURIComponent(
          fileName,
        )}"`,
      }),
      { expiresIn: DOWNLOAD_URL_TTL_SECONDS },
    );
  }

  /** Yukleme sonrasi gercek boyutu kaynagindan okur; istemciye guvenilmez. */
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

  /** Bucket herkese aciksa dogrudan URL; degilse imzali baglanti kullanilir. */
  publicUrl(key: string): string | null {
    return this.publicBaseUrl
      ? `${this.publicBaseUrl.replace(/\/$/, '')}/${key}`
      : null;
  }
}
