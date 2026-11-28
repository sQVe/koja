import type { WorkNeed } from './workIcon.ts';

const workNeedLabels: Record<WorkNeed, string> = {
  conflict: 'Conflict',
  failing: 'CI failing',
  review: 'Review feedback',
  restack: 'Restack needed',
  merge: 'Ready to merge',
};

export const workNeedLabel = (need: WorkNeed): string => workNeedLabels[need];
