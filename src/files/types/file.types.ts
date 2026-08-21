import { ObjectId } from 'mongodb';
import {
  AllowedContentType,
  FileOwnerEntity,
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
  uploadedByName: string;
  createdAt: string;
  /** Bucket herkese acik degilse null; indirme icin ayri uc kullanilir. */
  publicUrl: string | null;
}

export interface CreateFileInput {
  organizationId: ObjectId;
  key: string;
  name: string;
  contentType: AllowedContentType;
  size: number;
  ownerEntity: FileOwnerEntity;
  ownerId: ObjectId;
  uploadedByUserId: ObjectId;
  uploadedByName: string;
}
