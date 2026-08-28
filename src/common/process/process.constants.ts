export const PROCESS_STEPS = [
  'olcu',
  'teklif',
  'imalat',
  'teslimat',
  'montaj',
] as const;

export type ProcessStep = (typeof PROCESS_STEPS)[number];

export const PROCESS_STEP_LABELS: Record<ProcessStep, string> = {
  olcu: 'Ölçü',
  teklif: 'Teklif',
  imalat: 'Üretim',
  teslimat: 'Sevkiyat',
  montaj: 'Montaj',
};

export const MEMBER_ROLES = ['olcu', 'teklif', 'usta', 'sofor'] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

export const STEP_TO_ROLES: Record<ProcessStep, MemberRole[]> = {
  olcu: ['olcu'],
  teklif: ['teklif'],
  imalat: ['usta'],
  teslimat: ['sofor'],
  montaj: ['usta'],
};

/**
 * Sira artik kullanicinin belirledigi siradir: girdi sirasi korunur,
 * yalnizca gecersiz anahtarlar ve tekrarlar (ilk gorulen kalir) elenir.
 */
export function normalizeProcessSteps(steps: ProcessStep[]): ProcessStep[] {
  const seen = new Set<ProcessStep>();
  const ordered: ProcessStep[] = [];

  for (const step of steps) {
    if (!PROCESS_STEPS.includes(step) || seen.has(step)) {
      continue;
    }

    seen.add(step);
    ordered.push(step);
  }

  return ordered;
}

export function getAvailableRoles(steps: ProcessStep[] | null): MemberRole[] {
  if (!steps || steps.length === 0) {
    return [];
  }

  const roles = new Set<MemberRole>();

  for (const step of steps) {
    for (const role of STEP_TO_ROLES[step]) {
      roles.add(role);
    }
  }

  return MEMBER_ROLES.filter((role) => roles.has(role));
}
