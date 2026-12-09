import {
  Permission,
  RequirePermissions,
  requireCustomPermissions,
} from '../common/access/permissions';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  FileOwnerEntity,
  FilePurpose,
  MAX_FILE_BYTES,
} from '../common/file/file.constants';
import { StorageService } from '../storage/storage.service';
import { UsersService } from '../users/users.service';
import { ListFilesDto } from './dto/list-files.dto';
import { UploadFileDto } from './dto/upload-file.dto';
import { FilesService } from './files.service';
import { MulterExceptionFilter } from './multer-exception.filter';
import { MemoryUploadedFile } from './types/file.types';

const FILE_ACCESS: Record<FileOwnerEntity, [Permission, Permission]> = {
  work_order: ['work.read', 'work.write'],
  production: ['production.read', 'production.write'],
  shipment: ['shipping.read', 'shipping.write'],
  customer: ['finance.read', 'finance.write'],
  stock: ['stock.read', 'stock.write'],
};

@Controller('files')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequirePermissions()
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly storageService: StorageService,
    private readonly usersService: UsersService,
  ) {}

  /** Panelin dosya arayuzunu gostermeden once bakacagi durum ucu. */
  @Get('status')
  status() {
    return { configured: this.storageService.isConfigured() };
  }

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListFilesDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const ownerId = new ObjectId(query.ownerId);
    this.assertFileAccess(authUser, query.ownerEntity, false);

    await this.filesService.assertOwnerExists(
      organizationId,
      query.ownerEntity,
      ownerId,
    );

    const docs = await this.filesService.listByOwner(
      organizationId,
      query.ownerEntity,
      ownerId,
      query.purpose,
    );

    return docs.map((doc) => this.filesService.toResponse(doc));
  }

  /**
   * Dosya Nest uzerinden R2'ye yazilir. Tarayici bucket, anahtar veya
   * imzali URL gormez.
   */
  @Post()
  @UseFilters(MulterExceptionFilter)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_FILE_BYTES, files: 1 },
    }),
  )
  async upload(
    @CurrentUser() authUser: AuthenticatedUser,
    @UploadedFile() file: MemoryUploadedFile | undefined,
    @Body() dto: UploadFileDto,
  ) {
    if (!file) {
      throw new BadRequestException('Dosya gerekli');
    }

    const organizationId = new ObjectId(authUser.organizationId);
    const ownerId = new ObjectId(dto.ownerId);
    this.assertFileAccess(authUser, dto.ownerEntity, true, dto.purpose);

    await this.filesService.assertOwnerExists(
      organizationId,
      dto.ownerEntity,
      ownerId,
    );

    const actor = await this.usersService.findById(
      new ObjectId(authUser.userId),
    );

    const doc = await this.filesService.upload({
      organizationId,
      ownerEntity: dto.ownerEntity,
      ownerId,
      purpose: dto.purpose ?? null,
      originalName: file.originalname,
      size: file.size,
      buffer: file.buffer,
      uploadedByUserId: actor._id,
      uploadedByName: actor.name,
    });

    return this.filesService.toResponse(doc);
  }

  @Get(':id/content')
  async content(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<StreamableFile> {
    const organizationId = new ObjectId(authUser.organizationId);
    const fileId = this.toObjectId(id);
    if (authUser.role === 'custom') {
      const file = await this.filesService.findById(organizationId, fileId);
      this.assertFileAccess(authUser, file.ownerEntity, false, file.purpose);
    }
    const { doc, body } = await this.filesService.openStream(
      organizationId,
      fileId,
    );

    return new StreamableFile(body, {
      type: doc.contentType,
      disposition: this.contentDisposition(doc.name),
      length: doc.size,
    });
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    const organizationId = new ObjectId(authUser.organizationId);
    const fileId = this.toObjectId(id);
    if (authUser.role === 'custom') {
      const file = await this.filesService.findById(organizationId, fileId);
      this.assertFileAccess(authUser, file.ownerEntity, true, file.purpose);
    }
    await this.filesService.remove(organizationId, fileId);
  }

  private assertFileAccess(
    user: AuthenticatedUser,
    owner: FileOwnerEntity,
    write: boolean,
    purpose?: FilePurpose | null,
  ) {
    const [readPermission, writePermission] = FILE_ACCESS[owner];
    const permission =
      write && owner === 'work_order' && purpose === 'olcu'
        ? 'step.olcu'
        : write
          ? writePermission
          : readPermission;
    requireCustomPermissions(user, permission);
  }

  private contentDisposition(name: string): string {
    const fallback = name
      .replace(/[^\u0020-\u007E]/g, '_')
      .replace(/["\\]/g, '');

    return `inline; filename="${fallback || 'dosya'}"; filename*=UTF-8''${encodeURIComponent(name)}`;
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Dosya bulunamadı');
    }

    return new ObjectId(id);
  }
}
