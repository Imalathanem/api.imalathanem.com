export const PROCESS_STEPS = [
  'olcu',
  'teklif',
  'imalat',
  'teslimat',
  'montaj',
] as const;

export type ProcessStep = (typeof PROCESS_STEPS)[number];

export const MEMBER_ROLES = ['olcu', 'teklif', 'usta', 'sofor'] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

export const STEP_TO_ROLES: Record<ProcessStep, MemberRole[]> = {
  olcu: ['olcu'],
  teklif: ['teklif'],
  imalat: ['usta'],
  teslimat: ['sofor'],
  montaj: ['usta'],
};

export function normalizeProcessSteps(steps: ProcessStep[]): ProcessStep[] {
  const unique = new Set(steps);
  return PROCESS_STEPS.filter((step) => unique.has(step));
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
