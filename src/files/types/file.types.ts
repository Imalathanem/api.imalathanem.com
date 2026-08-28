import { ObjectId } from 'mongodb';
import {
  AllowedContentType,
  FileOwnerEntity,
  FilePurpose,
} from '../../common/file/file.constants';

export interface FileDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  /** R2 nesne anahtari; organizasyon onekiyle baslar. */
  key: string;
  name: string;
  contentType: AllowedContentType;
  size: number;
  ownerEntity: FileOwnerEntity;
  ownerId: ObjectId;
  /** Yoksa veya null ise genel ek (is emri altindaki Dosyalar bolumu). */
  purpose: FilePurpose | null;
  uploadedByUserId: ObjectId;
  uploadedByName: string;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface FileResponse {
  id: string;
  name: string;
  contentType: AllowedContentType;
  size: number;
  ownerEntity: FileOwnerEntity;
  ownerId: string;
  purpose: FilePurpose | null;
  uploadedByName: string;
  createdAt: string;
}

/** Multer bellek deposunun bizim kullandigimiz alanlari; `any` yok. */
export interface MemoryUploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface CreateFileInput {
  organizationId: ObjectId;
  key: string;
  name: string;
  contentType: AllowedContentType;
  size: number;
  ownerEntity: FileOwnerEntity;
  ownerId: ObjectId;
  purpose: FilePurpose | null;
  uploadedByUserId: ObjectId;
  uploadedByName: string;
}
