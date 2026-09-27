import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Filter, MongoServerError, ObjectId } from 'mongodb';
import { Readable } from 'stream';
import {
  AllowedContentType,
  FileListPurpose,
  FileOwnerEntity,
  FilePurpose,
  isFilePurpose,
  MAX_FILE_BYTES,
  formatBytes,
  toSafeKeySegment,
} from '../common/file/file.constants';
import { detectContentType } from '../common/file/file-signature';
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
   *
   * Amac verilirse 4. parca olur: org/entity/id/olcu/uuid-ad
   * Eski anahtarlar (amacsiz) 4 parcada kalir.
   */
  buildKey(
    organizationId: ObjectId,
    ownerEntity: FileOwnerEntity,
    ownerId: ObjectId,
    fileName: string,
    purpose?: FilePurpose,
  ): string {
    const parts = [
      organizationId.toHexString(),
      ownerEntity,
      ownerId.toHexString(),
    ];

    if (purpose) {
      parts.push(purpose);
    }

    parts.push(`${randomUUID()}-${toSafeKeySegment(fileName)}`);
    return parts.join('/');
  }

  parseKey(key: string): {
    organizationId: string;
    ownerEntity: FileOwnerEntity;
    ownerId: string;
    purpose: FilePurpose | null;
    fileName: string;
  } {
    const [organizationId, ownerEntity, ownerId, ...rest] = key.split('/');
    const purpose = rest[0] && isFilePurpose(rest[0]) ? rest[0] : null;
    const fileName = (purpose ? rest.slice(1) : rest).join('/');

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
      purpose,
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
    purpose?: FileListPurpose,
  ): Promise<FileDocument[]> {
    const filter: Filter<FileDocument> = {
      organizationId,
      ownerEntity,
      ownerId,
      deletedAt: null,
    };

    if (purpose === 'untagged') {
      // Mongo'da { field: null } hem null hem eksik alani tutar.
      filter.purpose = null;
    } else if (purpose) {
      filter.purpose = purpose;
    }

    return this.collection().find(filter).sort({ createdAt: -1 }).toArray();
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
      purpose: input.purpose,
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

  /**
   * Tip, tarayicinin bildirdigine degil icerigin ilk baytlarina gore
   * belirlenir: image/png diye gonderilen HTML ya da SVG kabul edilmez.
   */
  assertFile(buffer: Buffer): AllowedContentType {
    if (buffer.length <= 0) {
      throw new BadRequestException('Boş dosya yüklenemez');
    }

    if (buffer.length > MAX_FILE_BYTES) {
      throw new BadRequestException(
        `Dosya en fazla ${formatBytes(MAX_FILE_BYTES)} olabilir`,
      );
    }

    const detected = detectContentType(buffer);

    if (!detected) {
      throw new BadRequestException(
        'Yalnızca JPEG, PNG, WEBP, HEIC ve PDF yüklenebilir',
      );
    }

    return detected;
  }

  async upload(input: {
    organizationId: ObjectId;
    ownerEntity: FileOwnerEntity;
    ownerId: ObjectId;
    purpose: FilePurpose | null;
    originalName: string;
    size: number;
    buffer: Buffer;
    uploadedByUserId: ObjectId;
    uploadedByName: string;
  }): Promise<FileDocument> {
    const contentType = this.assertFile(input.buffer);
    const key = this.buildKey(
      input.organizationId,
      input.ownerEntity,
      input.ownerId,
      input.originalName,
      input.purpose ?? undefined,
    );
    const name = input.originalName.trim().slice(0, 255) || 'dosya';

    await this.storageService.put(key, input.buffer, contentType);

    try {
      return await this.create({
        organizationId: input.organizationId,
        key,
        name,
        contentType,
        size: input.size,
        ownerEntity: input.ownerEntity,
        ownerId: input.ownerId,
        purpose: input.purpose,
        uploadedByUserId: input.uploadedByUserId,
        uploadedByName: input.uploadedByName,
      });
    } catch (error) {
      await this.storageService.remove(key);
      throw error;
    }
  }

  async openStream(
    organizationId: ObjectId,
    id: ObjectId,
  ): Promise<{ doc: FileDocument; body: Readable }> {
    const doc = await this.findById(organizationId, id);
    const body = await this.storageService.getStream(doc.key);

    if (!body) {
      throw new NotFoundException('Dosya bulunamadı');
    }

    return { doc, body };
  }

  toResponse(doc: FileDocument): FileResponse {
    return {
      id: doc._id.toHexString(),
      name: doc.name,
      contentType: doc.contentType,
      size: doc.size,
      ownerEntity: doc.ownerEntity,
      ownerId: doc.ownerId.toHexString(),
      purpose: doc.purpose ?? null,
      uploadedByName: doc.uploadedByName,
      createdAt: doc.createdAt.toISOString(),
    };
  }
}
