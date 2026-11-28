import type { PullChecks } from '../../data/pullAnswer.ts';
import { pullStackNeed } from '../../data/pullNeeds.ts';
import type { Pull } from '../../data/pulls.ts';
import { partValueOf } from '../../data/pulls.ts';
import { workNeedLabel } from '../../kit/workNeed.ts';

const checksText: Record<PullChecks, string> = {
  failing: 'Checks failing',
  none: 'No checks',
  passing: 'Checks passing',
  running: 'Checks running',
};

export const ownPullStatus = (pull: Pull | null): string => {
  if (pull === null) {
    return 'Checks unknown';
  }

  const need = pullStackNeed(pull, 'none');

  if (need !== null) {
    return workNeedLabel(need);
  }

  const checks = partValueOf(pull.checks);

  return checks === null ? 'Checks unknown' : checksText[checks];
};
