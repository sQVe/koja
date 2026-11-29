import { emptyRecord, hasOnlyKeys, numberOf, recordOf } from '../fields.ts';

export type WatchAction = 'notify' | 'merge' | 'tell';

export interface SpaceWatch {
  pull: number;
  action: WatchAction;
}

export interface SpaceWatches {
  version: 1;
  watches: Record<string, SpaceWatch>;
}

export interface WatchStore {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
}

export const spaceWatchesKey = 'spaces.watches';

export const watchActions: readonly WatchAction[] = ['notify', 'merge', 'tell'];

export const watchActionLabels: Record<WatchAction, string> = {
  notify: 'Notify',
  merge: 'Merge',
  tell: 'Tell the agent',
};

export const emptySpaceWatches = (): SpaceWatches => ({
  version: 1,
  watches: emptyRecord<SpaceWatch>(),
});

const isWatchAction = (value: unknown): value is WatchAction =>
  watchActions.some((action) => action === value);

const isPullNumber = (value: unknown): value is number => {
  const number = numberOf(value);

  return number !== null && Number.isInteger(number) && number > 0;
};

const watchOf = (value: unknown): SpaceWatch | null => {
  const watch = recordOf(value);

  if (!hasOnlyKeys(watch, ['pull', 'action'])) {
    return null;
  }

  const pull = watch['pull'];
  const action = watch['action'];

  if (!isPullNumber(pull) || !isWatchAction(action)) {
    return null;
  }

  return { pull, action };
};

// A broken entry is dropped on its own, so one bad watch keeps the others.
export const readSpaceWatches = (get: (key: string) => unknown): SpaceWatches => {
  const stored = recordOf(get(spaceWatchesKey));

  if (stored['version'] !== 1) {
    return emptySpaceWatches();
  }

  const watches = emptyRecord<SpaceWatch>();

  for (const [spaceId, value] of Object.entries(recordOf(stored['watches']))) {
    const watch = watchOf(value);

    if (watch !== null) {
      watches[spaceId] = watch;
    }
  }

  return { version: 1, watches };
};

export const watchAt = (watches: SpaceWatches, spaceId: string): SpaceWatch | null => {
  if (!Object.hasOwn(watches.watches, spaceId)) {
    return null;
  }

  return watches.watches[spaceId] ?? null;
};

// A watch only marks the menu entry of the pull it was set on, so a watch left on an older pull
// never shows as the current pull's.
export const watchActionAt = (
  watches: SpaceWatches,
  spaceId: string,
  pull: number,
): WatchAction | null => {
  const watch = watchAt(watches, spaceId);

  return watch?.pull === pull ? watch.action : null;
};

// A null watch clears the space's watch, so a space holds at most one.
export const withWatch = (
  watches: SpaceWatches,
  spaceId: string,
  watch: SpaceWatch | null,
): SpaceWatches => {
  const next = emptyRecord<SpaceWatch>();

  for (const [id, entry] of Object.entries(watches.watches)) {
    if (id !== spaceId) {
      next[id] = entry;
    }
  }

  if (watch !== null) {
    next[spaceId] = watch;
  }

  return { version: 1, watches: next };
};

export const clearWatches = (watches: SpaceWatches, spaceIds: readonly string[]): SpaceWatches =>
  spaceIds.reduce((cleared, spaceId) => withWatch(cleared, spaceId, null), watches);

export const writeSpaceWatches = (store: WatchStore, watches: SpaceWatches): void => {
  store.set(spaceWatchesKey, watches);
};
