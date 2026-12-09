import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import {
  getAvailableRoles,
  normalizeProcessSteps,
  ProcessStep,
} from '../common/process/process.constants';
import { slugifyOrganizationName } from '../common/utils/slug.util';
import { DatabaseService } from '../database/database.service';
import { ORGANIZATIONS_COLLECTION } from './documents/organization.document';
import {
  OrganizationDocument,
  OrganizationResponse,
  OrganizationBilling,
  OrganizationStatus,
} from './types/organization.types';

@Injectable()
export class OrganizationsService {
  private readonly logger = new Logger(OrganizationsService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  async create(name: string): Promise<OrganizationDocument> {
    const slug = await this.generateUniqueSlug(name);
    const now = new Date();

    const organization: OrganizationDocument = {
      _id: new ObjectId(),
      name: name.trim(),
      slug,
      status: 'active',
      processSteps: null,
      processConfiguredAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const collection = this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION);

    await collection.insertOne(organization);
    return organization;
  }

  async findById(id: ObjectId): Promise<OrganizationDocument> {
    const organization = await this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION)
      .findOne({ _id: id });

    if (!organization) {
      throw new NotFoundException('Firma bulunamadı');
    }

    return this.withProcessDefaults(organization);
  }

  async listForOps(search: string, before?: string) {
    const pageSize = 25;
    const pattern = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rows = await this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION)
      .find({
        ...(before && { _id: { $lt: new ObjectId(before) } }),
        ...(pattern && {
          $or: [
            { name: { $regex: pattern, $options: 'i' } },
            { slug: { $regex: pattern, $options: 'i' } },
          ],
        }),
      })
      .project<
        Pick<
          OrganizationDocument,
          '_id' | 'name' | 'slug' | 'status' | 'createdAt'
        >
      >({
        name: 1,
        slug: 1,
        status: 1,
        createdAt: 1,
      })
      .sort({ _id: -1 })
      .limit(pageSize + 1)
      .toArray();

    const items = rows.slice(0, pageSize);
    return {
      items: items.map(({ _id, name, slug, status, createdAt }) => ({
        id: _id.toHexString(),
        name,
        slug,
        status: status ?? 'active',
        createdAt,
      })),
      nextCursor:
        rows.length > pageSize ? items[pageSize - 1]._id.toHexString() : null,
    };
  }

  async updateStatus(id: ObjectId, status: OrganizationStatus): Promise<void> {
    const result = await this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION)
      .findOneAndUpdate(
        { _id: id },
        [
          {
            $set: {
              status,
              updatedAt: {
                $cond: [{ $eq: ['$status', status] }, '$updatedAt', '$$NOW'],
              },
            },
          },
        ],
        { projection: { status: 1 } },
      );

    if (!result) {
      throw new NotFoundException('Firma bulunamadı');
    }
    if (result.status !== status) {
      this.logger.log(
        `Operasyon firma erişimini güncelledi: ${id.toHexString()} ${status}`,
      );
    }
  }

  async updateProcessSteps(
    id: ObjectId,
    steps: ProcessStep[],
  ): Promise<OrganizationDocument> {
    const normalized = normalizeProcessSteps(steps);
    const now = new Date();

    const result = await this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION)
      .findOneAndUpdate(
        { _id: id },
        {
          $set: {
            processSteps: normalized,
            processConfiguredAt: now,
            updatedAt: now,
          },
        },
        { returnDocument: 'after' },
      );

    if (!result) {
      throw new NotFoundException('Firma bulunamadı');
    }

    return this.withProcessDefaults(result);
  }

  async updateBilling(
    id: ObjectId,
    billing: OrganizationBilling,
  ): Promise<OrganizationDocument> {
    const result = await this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION)
      .findOneAndUpdate(
        { _id: id },
        { $set: { billing, updatedAt: new Date() } },
        { returnDocument: 'after' },
      );

    if (!result) {
      throw new NotFoundException('Firma bulunamadı');
    }

    return this.withProcessDefaults(result);
  }

  toResponse(organization: OrganizationDocument): OrganizationResponse {
    const processSteps = organization.processSteps ?? null;

    return {
      id: organization._id.toHexString(),
      name: organization.name,
      slug: organization.slug,
      processSteps,
      processConfiguredAt: organization.processConfiguredAt
        ? organization.processConfiguredAt.toISOString()
        : null,
      availableRoles: getAvailableRoles(processSteps),
      billing: organization.billing ?? null,
    };
  }

  async deleteById(id: ObjectId): Promise<void> {
    await this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION)
      .deleteOne({ _id: id });
  }

  private withProcessDefaults(
    organization: OrganizationDocument,
  ): OrganizationDocument {
    return {
      ...organization,
      processSteps: organization.processSteps ?? null,
      processConfiguredAt: organization.processConfiguredAt ?? null,
    };
  }

  private async generateUniqueSlug(name: string): Promise<string> {
    const baseSlug = slugifyOrganizationName(name);

    if (!baseSlug) {
      throw new ConflictException('Firma adından geçerli bir slug üretilemedi');
    }

    const collection = this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION);

    let candidate = baseSlug;
    let suffix = 2;

    while (await collection.findOne({ slug: candidate })) {
      candidate = `${baseSlug}-${suffix}`;
      suffix += 1;

      if (suffix > 100) {
        throw new ConflictException('Firma slug çakışması çözülemedi');
      }
    }

    return candidate;
  }
}
