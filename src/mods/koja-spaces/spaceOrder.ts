import { sameItems } from '../../data/fields.ts';
import type { SpaceOrder } from '../../kit/spaceOrder.ts';
import { clearSpaceOrder, readSpaceOrder, writeSpaceOrder } from '../../kit/spaceOrder.ts';
import type { Project } from './projects.ts';
import { rootSpaceIds, shownSpaces } from './projects.ts';

interface OrderStore {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
}

export interface OrderPublisher {
  plan: (projects: Project[], liveIds: readonly string[]) => SpaceOrder;
  flush: () => void;
  published: () => SpaceOrder | null;
  clear: () => void;
}

const hiddenIds = (shown: readonly string[], liveIds: readonly string[]): string[] => {
  const shownIds = new Set(shown);

  return liveIds.filter((id) => !shownIds.has(id));
};

const sameOrder = (left: SpaceOrder, right: SpaceOrder): boolean =>
  sameItems(left.shown, right.shown) &&
  sameItems(left.hidden, right.hidden) &&
  sameItems(left.roots, right.roots);

// Herdr re-renders every mod on each shared write, so an unchanged order must not be written again.
export const createOrderPublisher = ({ get, set }: OrderStore): OrderPublisher => {
  let pending: SpaceOrder | null = null;

  let written: SpaceOrder | null = null;

  const plan = (projects: Project[], liveIds: readonly string[]): SpaceOrder => {
    const shown = shownSpaces(projects).map((row) => row.space.id);
    const roots = rootSpaceIds(projects);

    pending = { shown, hidden: hiddenIds(shown, liveIds), roots };

    return pending;
  };

  const flush = (): void => {
    const next = pending;

    if (next === null) {
      return;
    }

    const stored = readSpaceOrder(get);
    const unchanged = written !== null && sameOrder(next, written);

    if (unchanged && stored !== null) {
      pending = null;

      return;
    }

    writeSpaceOrder(set, next);

    written = next;
    pending = null;
  };

  return {
    plan,
    flush,
    published: () => written,
    clear: () => {
      pending = null;
      written = null;
      clearSpaceOrder(set);
    },
  };
};
