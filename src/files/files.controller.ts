import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UsersService } from '../users/users.service';
import {
  StorageService,
  UPLOAD_URL_TTL_SECONDS,
} from '../storage/storage.service';
import { ConfirmUploadDto } from './dto/confirm-upload.dto';
import { CreateUploadUrlDto } from './dto/create-upload-url.dto';
import { ListFilesDto } from './dto/list-files.dto';
import { FilesService } from './files.service';

@Controller('files')
@UseGuards(JwtAuthGuard, RolesGuard)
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

    await this.filesService.assertOwnerExists(
      organizationId,
      query.ownerEntity,
      ownerId,
    );

    const docs = await this.filesService.listByOwner(
      organizationId,
      query.ownerEntity,
      ownerId,
    );

    return docs.map((doc) => this.filesService.toResponse(doc));
  }

  /**
   * 1. adim: imzali yukleme baglantisi. Tarayici dosyayi dogrudan R2'ye koyar,
   * API dosya trafigini tasimaz.
   */
  @Post('upload-url')
  async createUploadUrl(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateUploadUrlDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const ownerId = new ObjectId(dto.ownerId);

    await this.filesService.assertOwnerExists(
      organizationId,
      dto.ownerEntity,
      ownerId,
    );

    const key = this.filesService.buildKey(
      organizationId,
      dto.ownerEntity,
      ownerId,
      dto.name,
    );

    const uploadUrl = await this.storageService.createUploadUrl(
      key,
      dto.contentType,
    );

    return { key, uploadUrl, expiresIn: UPLOAD_URL_TTL_SECONDS };
  }

  /**
   * 2. adim: yukleme sonrasi kayit. Boyut ve tur istemcinin beyanindan degil,
   * R2'deki nesneden okunur.
   */
  @Post('confirm')
  async confirm(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: ConfirmUploadDto,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    const parsed = this.filesService.parseKey(dto.key);

    // Anahtar baska bir organizasyona aitse hicbir sey soylenmeden reddedilir.
    if (parsed.organizationId !== authUser.organizationId) {
      throw new ForbiddenException('Bu dosyaya erişiminiz yok');
    }

    const ownerId = new ObjectId(parsed.ownerId);
    await this.filesService.assertOwnerExists(
      organizationId,
      parsed.ownerEntity,
      ownerId,
    );

    const verified = await this.filesService.verifyUploaded(dto.key);
    const actor = await this.usersService.findById(
      new ObjectId(authUser.userId),
    );

    const doc = await this.filesService.create({
      organizationId,
      key: dto.key,
      name: this.originalName(parsed.fileName),
      contentType: verified.contentType,
      size: verified.size,
      ownerEntity: parsed.ownerEntity,
      ownerId,
      uploadedByUserId: actor._id,
      uploadedByName: actor.name,
    });

    return this.filesService.toResponse(doc);
  }

  @Get(':id/download-url')
  async downloadUrl(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.filesService.findById(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );

    const url = await this.storageService.createDownloadUrl(doc.key, doc.name);

    return { url };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.filesService.remove(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  /** Anahtardaki uuid onekini atar; kalan kismi gorunen dosya adi olur. */
  private originalName(keySegment: string): string {
    return keySegment.replace(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i,
      '',
    );
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Dosya bulunamadı');
    }

    return new ObjectId(id);
  }
}
