import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { MongoServerError, ObjectId } from 'mongodb';
import {
  AllowedContentType,
  ALLOWED_CONTENT_TYPES,
  FileOwnerEntity,
  MAX_FILE_BYTES,
  formatBytes,
  toSafeKeySegment,
} from '../common/file/file.constants';
import { DatabaseService } from '../database/database.service';
import { StorageService } from '../storage/storage.service';
import { FILES_COLLECTION } from './documents/file.document';
import {
  CreateFileInput,
  FileDocument,
  FileResponse,
} from './types/file.types';

const DUPLICATE_KEY_ERROR = 11000;

/** Dosyanin baglanacagi kaydin gercekten var oldugu bu koleksiyonlardan dogrulanir. */
const OWNER_COLLECTIONS: Record<FileOwnerEntity, string> = {
  work_order: 'work_orders',
  production: 'production_jobs',
  shipment: 'shipments',
  customer: 'customers',
  stock: 'stock_items',
};

@Injectable()
export class FilesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<FileDocument>(FILES_COLLECTION);
  }

  /**
   * Anahtar sunucuda uretilir ve organizasyon onekiyle baslar.
   * Boylece onay adiminda anahtarin sahibi anahtarin kendisinden dogrulanir;
   * ayrica bekleyen yukleme durumu tutmaya gerek kalmaz.
   */
  buildKey(
    organizationId: ObjectId,
    ownerEntity: FileOwnerEntity,
    ownerId: ObjectId,
    fileName: string,
  ): string {
    return [
      organizationId.toHexString(),
      ownerEntity,
      ownerId.toHexString(),
      `${randomUUID()}-${toSafeKeySegment(fileName)}`,
    ].join('/');
  }

  parseKey(key: string): {
    organizationId: string;
    ownerEntity: FileOwnerEntity;
    ownerId: string;
    fileName: string;
  } {
    const [organizationId, ownerEntity, ownerId, ...rest] = key.split('/');
    const fileName = rest.join('/');

    if (
      !organizationId ||
      !ownerEntity ||
      !ownerId ||
      !fileName ||
      !(ownerEntity in OWNER_COLLECTIONS) ||
      !ObjectId.isValid(organizationId) ||
      !ObjectId.isValid(ownerId)
    ) {
      throw new BadRequestException('Geçersiz dosya anahtarı');
    }

    return {
      organizationId,
      ownerEntity: ownerEntity as FileOwnerEntity,
      ownerId,
      fileName,
    };
  }

  /** Baglanacak kayit ayni organizasyonda ve silinmemis olmali. */
  async assertOwnerExists(
    organizationId: ObjectId,
    ownerEntity: FileOwnerEntity,
    ownerId: ObjectId,
  ): Promise<void> {
    const found = await this.databaseService
      .getCatalogDb()
      .collection(OWNER_COLLECTIONS[ownerEntity])
      .findOne(
        { _id: ownerId, organizationId, deletedAt: null },
        { projection: { _id: 1 } },
      );

    if (!found) {
      throw new NotFoundException('Dosyanın bağlanacağı kayıt bulunamadı');
    }
  }

  async listByOwner(
    organizationId: ObjectId,
    ownerEntity: FileOwnerEntity,
    ownerId: ObjectId,
  ): Promise<FileDocument[]> {
    return this.collection()
      .find({
        organizationId,
        ownerEntity,
        ownerId,
        deletedAt: null,
      })
      .sort({ createdAt: -1 })
      .toArray();
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<FileDocument> {
    const doc = await this.collection().findOne({ _id: id });

    if (!doc || !doc.organizationId.equals(organizationId) || doc.deletedAt) {
      throw new NotFoundException('Dosya bulunamadı');
    }

    return doc;
  }

  async create(input: CreateFileInput): Promise<FileDocument> {
    const doc: FileDocument = {
      _id: new ObjectId(),
      organizationId: input.organizationId,
      key: input.key,
      name: input.name,
      contentType: input.contentType,
      size: input.size,
      ownerEntity: input.ownerEntity,
      ownerId: input.ownerId,
      uploadedByUserId: input.uploadedByUserId,
      uploadedByName: input.uploadedByName,
      deletedAt: null,
      createdAt: new Date(),
    };

    try {
      await this.collection().insertOne(doc);
      return doc;
    } catch (error) {
      // Ayni anahtar iki kez onaylanamaz.
      if (
        error instanceof MongoServerError &&
        error.code === DUPLICATE_KEY_ERROR
      ) {
        throw new BadRequestException('Bu dosya zaten kaydedilmiş');
      }
      throw error;
    }
  }

  /** Kayit soft delete; R2 nesnesi gercekten silinir (depolama maliyeti birikmesin). */
  async remove(organizationId: ObjectId, id: ObjectId): Promise<FileDocument> {
    const doc = await this.findById(organizationId, id);

    await this.collection().updateOne(
      { _id: id, organizationId },
      { $set: { deletedAt: new Date() } },
    );

    await this.storageService.remove(doc.key);

    return doc;
  }

  /** Yuklemenin gercekten yapildigini ve sinirlar icinde oldugunu kaynagindan dogrular. */
  async verifyUploaded(key: string): Promise<{
    size: number;
    contentType: AllowedContentType;
  }> {
    const head = await this.storageService.head(key);

    if (!head) {
      throw new BadRequestException(
        'Dosya depoya ulaşmamış. Yüklemeyi tekrar deneyin.',
      );
    }

    if (head.size <= 0) {
      throw new BadRequestException('Boş dosya yüklenemez');
    }

    if (head.size > MAX_FILE_BYTES) {
      throw new BadRequestException(
        `Dosya en fazla ${formatBytes(MAX_FILE_BYTES)} olabilir`,
      );
    }

    const contentType = head.contentType as AllowedContentType | null;

    if (!contentType || !ALLOWED_CONTENT_TYPES.includes(contentType)) {
      throw new BadRequestException('Bu dosya türü kabul edilmiyor');
    }

    return { size: head.size, contentType };
  }

  toResponse(doc: FileDocument): FileResponse {
    return {
      id: doc._id.toHexString(),
      name: doc.name,
      contentType: doc.contentType,
      size: doc.size,
      ownerEntity: doc.ownerEntity,
      ownerId: doc.ownerId.toHexString(),
      uploadedByName: doc.uploadedByName,
      createdAt: doc.createdAt.toISOString(),
      publicUrl: this.storageService.publicUrl(doc.key),
    };
  }
}
