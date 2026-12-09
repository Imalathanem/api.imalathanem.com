import { ForbiddenException, SetMetadata } from '@nestjs/common';
import {
  MemberRole,
  PROCESS_STEP_LABELS,
  PROCESS_STEPS,
  ProcessStep,
  STEP_TO_ROLES,
} from '../process/process.constants';

export type Permission =
  | 'work.read'
  | 'work.write'
  | 'work.note'
  | 'work.advance'
  | 'quote.read'
  | 'quote.write'
  | 'production.read'
  | 'production.write'
  | 'shipping.read'
  | 'shipping.write'
  | 'stock.read'
  | 'stock.write'
  | 'finance.read'
  | 'finance.write'
  | 'reports.finance'
  | `step.${ProcessStep}`;

export interface PermissionOption {
  id: Permission;
  label: string;
  requires: readonly Permission[];
}

export const PERMISSION_GROUPS: {
  label: string;
  options: PermissionOption[];
}[] = [
  {
    label: 'İş emirleri',
    options: [
      { id: 'work.read', label: 'İş emirlerini görüntüle', requires: [] },
      {
        id: 'work.write',
        label: 'İş emri oluştur ve düzenle',
        requires: ['work.read'],
      },
      { id: 'work.note', label: 'Not ekle', requires: ['work.read'] },
      { id: 'work.advance', label: 'Durumu ilerlet', requires: ['work.read'] },
    ],
  },
  {
    label: 'Teklifler',
    options: [
      {
        id: 'quote.read',
        label: 'Teklifleri ve tutarları görüntüle',
        requires: ['work.read'],
      },
      {
        id: 'quote.write',
        label: 'Teklifleri yönet',
        requires: ['quote.read', 'stock.read'],
      },
    ],
  },
  {
    label: 'İş emri adımları',
    options: PROCESS_STEPS.map((step) => ({
      id: `step.${step}`,
      label: `${PROCESS_STEP_LABELS[step]} adımını kaydet`,
      requires:
        step === 'teklif'
          ? ['quote.read']
          : step === 'olcu'
            ? ['work.read', 'stock.read']
            : ['work.read'],
    })),
  },
  {
    label: 'Üretim',
    options: [
      {
        id: 'production.read',
        label: 'Üretim kayıtlarını görüntüle',
        requires: [],
      },
      {
        id: 'production.write',
        label: 'Üretim kayıtlarını ve durumlarını yönet',
        requires: ['production.read'],
      },
    ],
  },
  {
    label: 'Sevkiyat',
    options: [
      {
        id: 'shipping.read',
        label: 'Sevkiyat kayıtlarını görüntüle',
        requires: [],
      },
      {
        id: 'shipping.write',
        label: 'Sevkiyat kayıtlarını ve durumlarını yönet',
        requires: ['shipping.read'],
      },
    ],
  },
  {
    label: 'Stok',
    options: [
      { id: 'stock.read', label: 'Stok kayıtlarını görüntüle', requires: [] },
      {
        id: 'stock.write',
        label: 'Stok kayıtlarını ve hareketlerini yönet',
        requires: ['stock.read'],
      },
    ],
  },
  {
    label: 'Muhasebe ve raporlar',
    options: [
      {
        id: 'finance.read',
        label:
          'Cari, fatura (tekliften oluşanlar dahil), tahsilat ve kasa kayıtlarını görüntüle',
        requires: [],
      },
      {
        id: 'finance.write',
        label: 'Muhasebe işlemlerini yap',
        requires: ['finance.read'],
      },
      {
        id: 'reports.finance',
        label: 'Mali raporları görüntüle',
        requires: [
          'finance.read',
          'work.read',
          'production.read',
          'shipping.read',
          'stock.read',
        ],
      },
    ],
  },
];

const options = PERMISSION_GROUPS.flatMap((group) => group.options);
export const PERMISSIONS = options.map(({ id }) => id);

export function expandPermissions(
  selected: readonly Permission[],
): Permission[] {
  const expanded = new Set<Permission>();
  function add(permission: Permission) {
    if (expanded.has(permission)) return;
    expanded.add(permission);
    options.find(({ id }) => id === permission)?.requires.forEach(add);
  }
  selected.forEach(add);
  return PERMISSIONS.filter((permission) => expanded.has(permission));
}

export function presetPermissions(role: MemberRole): Permission[] {
  const permissions: Permission[] = [
    'work.read',
    'work.note',
    'quote.read',
    'production.read',
    'shipping.read',
    'stock.read',
  ];
  if (role === 'teklif')
    permissions.push(
      'work.write',
      'quote.write',
      'finance.write',
      'reports.finance',
    );
  if (role === 'usta')
    permissions.push('production.write', 'stock.write', 'work.advance');
  if (role === 'sofor') permissions.push('shipping.write', 'work.advance');
  for (const step of PROCESS_STEPS) {
    if (STEP_TO_ROLES[step].includes(role)) permissions.push(`step.${step}`);
  }
  return expandPermissions(permissions);
}

export interface AccessSubject {
  role: 'owner' | 'custom' | MemberRole;
  permissions?: readonly Permission[];
}

export function hasPermission(
  subject: AccessSubject,
  permission: Permission,
): boolean {
  if (subject.role === 'owner') return true;
  return subject.role === 'custom'
    ? subject.permissions?.includes(permission) === true
    : presetPermissions(subject.role).includes(permission);
}

export function requireCustomPermissions(
  subject: AccessSubject,
  ...permissions: Permission[]
): void {
  if (
    subject.role === 'custom' &&
    !permissions.every((permission) => hasPermission(subject, permission))
  ) {
    throw new ForbiddenException('Bu işlem için yetkiniz yok');
  }
}

export const PERMISSIONS_KEY = 'custom-role-permissions';
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
