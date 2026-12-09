import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MongoServerError, ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import {
  expandPermissions,
  Permission,
  PERMISSIONS,
  PERMISSION_GROUPS,
  presetPermissions,
} from '../common/access/permissions';
import { MEMBER_ROLES } from '../common/process/process.constants';

const PRESET_NAMES = ['Ölçü', 'Teklif', 'Usta', 'Şoför'];
const roleNameKey = (name: string) =>
  name.normalize('NFC').toLocaleLowerCase('tr-TR');

interface RoleDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  name: string;
  nameKey: string;
  selectedPermissions: Permission[];
}

@Injectable()
export class RolesService {
  constructor(private readonly database: DatabaseService) {}

  private collection() {
    return this.database.getCatalogDb().collection<RoleDocument>('roles');
  }

  async catalog(organizationId: ObjectId) {
    const roles = await this.collection()
      .find({ organizationId })
      .sort({ name: 1 })
      .toArray();
    return {
      groups: PERMISSION_GROUPS,
      presets: MEMBER_ROLES.map((id, index) => ({
        id,
        name: PRESET_NAMES[index],
        permissions: presetPermissions(id),
      })),
      roles: roles.map((role) => this.toResponse(role)),
    };
  }

  async find(organizationId: ObjectId, id: ObjectId) {
    return this.collection().findOne({ _id: id, organizationId });
  }

  async save(
    organizationId: ObjectId,
    name: string,
    selectedPermissions: Permission[],
    id?: ObjectId,
  ) {
    name = name.trim().normalize('NFC');
    const nameKey = roleNameKey(name);
    if (
      !name ||
      [...PRESET_NAMES, 'Sahip'].some(
        (reserved) => roleNameKey(reserved) === nameKey,
      )
    ) {
      throw new BadRequestException('Özel rol için farklı bir ad girin');
    }
    if (
      !selectedPermissions.length ||
      selectedPermissions.some(
        (permission) => !PERMISSIONS.includes(permission),
      )
    ) {
      throw new BadRequestException('En az bir geçerli yetki seçin');
    }

    const fields = { name, nameKey, selectedPermissions };
    try {
      if (id) {
        const role = await this.collection().findOneAndUpdate(
          { _id: id, organizationId },
          { $set: fields },
          { returnDocument: 'after' },
        );
        if (!role) throw new NotFoundException('Rol bulunamadı');
        return this.toResponse(role);
      }

      const role = { _id: new ObjectId(), organizationId, ...fields };
      await this.collection().insertOne(role);
      return this.toResponse(role);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new ConflictException('Bu rol adı zaten kullanılıyor');
      }
      throw error;
    }
  }

  private toResponse(role: RoleDocument) {
    return {
      id: role._id.toHexString(),
      name: role.name,
      selectedPermissions: role.selectedPermissions,
      permissions: expandPermissions(role.selectedPermissions),
    };
  }
}
