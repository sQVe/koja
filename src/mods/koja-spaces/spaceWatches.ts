import type { PaneInfo, SpaceInfo } from 'herdr';

import type { DataState } from '../../data/consumer.ts';
import { placeOfSpace } from '../../data/places.ts';
import { pullStackNeed } from '../../data/pullNeeds.ts';
import { worktreeStackFactsOf } from '../../data/spaceStack.ts';
import type { SpaceWatch, WatchAction } from '../../kit/space/watches.ts';
import { gitInfoAt, pullFailedAt } from './gitFacts.ts';
import type { GitInfo } from './tree.ts';

// What a watch may act on. `unread` and `failed` keep the watch: a fact the data layer could not
// read never decides an action.
export type WatchRead =
  | { kind: 'unread' }
  | { kind: 'failed' }
  | { kind: 'read'; ownPull: WatchPull | null };

export interface WatchPull {
  number: number;
  url: string | null;
  title: string;
  state: string;
  ready: boolean;
}

export interface WatchedSpace {
  read: WatchRead;
  folder: string;
  machine: string | null;
}

export interface WatchTarget {
  spaceId: string;
  pull: number;
  url: string | null;
  title: string;
  folder: string;
  machine: string | null;
}

export type WatchStep =
  | { kind: 'clear'; spaceId: string }
  | { kind: 'fire'; spaceId: string; action: WatchAction; target: WatchTarget };

const watchReadOf = (state: DataState, git: GitInfo | null): WatchRead => {
  if (state.kind === 'unavailable' || git === null) {
    return { kind: 'unread' };
  }

  if (pullFailedAt(state, git)) {
    return { kind: 'failed' };
  }

  const ownPull = worktreeStackFactsOf(state.snapshot.facts, git.worktreeKey)?.ownPull ?? null;

  if (ownPull === null) {
    return { kind: 'read', ownPull: null };
  }

  // A stack can record a pull the read did not return, such as a fork's. Its state is unknown, so
  // the watch waits for a read that names it.
  if (ownPull.pull === null) {
    return { kind: 'unread' };
  }

  const { pull } = ownPull;

  return {
    kind: 'read',
    ownPull: {
      number: ownPull.number,
      url: pull.url,
      title: pull.title,
      state: pull.state,
      ready: pullStackNeed(pull, 'none') === 'merge',
    },
  };
};

export const watchedSpacesOf = (
  state: DataState,
  spaceList: SpaceInfo[],
  paneList: PaneInfo[],
  watches: Readonly<Record<string, SpaceWatch>>,
): Map<string, WatchedSpace> => {
  const watched = new Map<string, WatchedSpace>();

  for (const space of spaceList) {
    if (!Object.hasOwn(watches, space.id)) {
      continue;
    }

    const git = gitInfoAt(state, placeOfSpace(space, paneList)) ?? null;

    watched.set(space.id, {
      read: watchReadOf(state, git),
      folder: git?.root ?? space.folder,
      machine: git?.repo.machine ?? space.machine,
    });
  }

  return watched;
};

const keepsWatch = (ownPull: WatchPull | null, pull: number): ownPull is WatchPull =>
  ownPull?.number === pull && ownPull.state === 'OPEN';

const fireStep = (spaceId: string, watch: SpaceWatch, space: WatchedSpace): WatchStep | null => {
  if (space.read.kind !== 'read') {
    return null;
  }

  const { ownPull } = space.read;

  if (!keepsWatch(ownPull, watch.pull)) {
    return { kind: 'clear', spaceId };
  }

  if (!ownPull.ready) {
    return null;
  }

  return {
    kind: 'fire',
    spaceId,
    action: watch.action,
    target: {
      spaceId,
      pull: watch.pull,
      url: ownPull.url,
      title: ownPull.title,
      folder: space.folder,
      machine: space.machine,
    },
  };
};

// A watch clears when its space is gone, when its own pull changed, closed, or merged by other
// means, and after it fires.
export const watchSteps = (
  watches: Readonly<Record<string, SpaceWatch>>,
  spaces: ReadonlyMap<string, WatchedSpace>,
): WatchStep[] => {
  const steps: WatchStep[] = [];

  for (const [spaceId, watch] of Object.entries(watches)) {
    const space = spaces.get(spaceId);

    if (space === undefined) {
      steps.push({ kind: 'clear', spaceId });

      continue;
    }

    const step = fireStep(spaceId, watch, space);

    if (step !== null) {
      steps.push(step);
    }
  }

  return steps;
};
