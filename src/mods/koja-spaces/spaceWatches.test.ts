import { describe, expect, test } from 'bun:test';

import type { SpaceWatch } from '../../kit/space/watches.ts';
import type { WatchPull, WatchRead, WatchedSpace } from './spaceWatches.ts';
import { watchSteps } from './spaceWatches.ts';

const readyPull: WatchPull = {
  number: 505,
  url: 'https://example.invalid/koja/pull/505',
  title: 'The watched pull',
  state: 'OPEN',
  ready: true,
};

const watched = (read: WatchRead): WatchedSpace => ({
  read,
  folder: '/code/koja',
  machine: null,
});

const read = (ownPull: WatchPull | null): WatchRead => ({ kind: 'read', ownPull });

const watch = (action: SpaceWatch['action'] = 'merge', pull = 505): SpaceWatch => ({
  pull,
  action,
});

const stepsOf = (
  watches: Record<string, SpaceWatch>,
  spaces: Record<string, WatchedSpace>,
): ReturnType<typeof watchSteps> => watchSteps(watches, new Map(Object.entries(spaces)));

describe('space watch steps', () => {
  test('a ready own pull fires the chosen action once with the space and pull facts', () => {
    expect(stepsOf({ 'space-1': watch() }, { 'space-1': watched(read(readyPull)) })).toEqual([
      {
        kind: 'fire',
        spaceId: 'space-1',
        action: 'merge',
        target: {
          spaceId: 'space-1',
          pull: 505,
          url: readyPull.url,
          title: readyPull.title,
          folder: '/code/koja',
          machine: null,
        },
      },
    ]);
  });

  test('a pull that is not ready keeps the watch', () => {
    const open = { ...readyPull, ready: false };

    expect(stepsOf({ 'space-1': watch() }, { 'space-1': watched(read(open)) })).toEqual([]);
  });

  test('a failed PR read keeps the watch and fires nothing', () => {
    expect(stepsOf({ 'space-1': watch() }, { 'space-1': watched({ kind: 'failed' }) })).toEqual([]);
  });

  test('facts the data layer has not read keep the watch', () => {
    expect(stepsOf({ 'space-1': watch() }, { 'space-1': watched({ kind: 'unread' }) })).toEqual([]);
  });

  test('a changed own pull clears the watch without firing', () => {
    const changed = { ...readyPull, number: 506 };

    expect(stepsOf({ 'space-1': watch() }, { 'space-1': watched(read(changed)) })).toEqual([
      { kind: 'clear', spaceId: 'space-1' },
    ]);
  });

  test('a pull that closed or merged by other means clears the watch without firing', () => {
    const merged = { ...readyPull, state: 'MERGED', ready: false };

    expect(stepsOf({ 'space-1': watch() }, { 'space-1': watched(read(merged)) })).toEqual([
      { kind: 'clear', spaceId: 'space-1' },
    ]);
  });

  test('a space whose branch has no pull clears the watch without firing', () => {
    expect(stepsOf({ 'space-1': watch() }, { 'space-1': watched(read(null)) })).toEqual([
      { kind: 'clear', spaceId: 'space-1' },
    ]);
  });

  test('a closed space clears its watch', () => {
    expect(stepsOf({ 'space-1': watch() }, {})).toEqual([{ kind: 'clear', spaceId: 'space-1' }]);
  });

  test('each watch takes its own step, in the store order', () => {
    const steps = stepsOf(
      { 'space-1': watch('notify'), 'space-2': watch('tell'), 'space-3': watch('merge') },
      {
        'space-1': watched(read(readyPull)),
        'space-2': watched({ kind: 'failed' }),
        'space-3': watched(read({ ...readyPull, number: 506 })),
      },
    );

    expect(steps.map((step) => [step.kind, step.spaceId])).toEqual([
      ['fire', 'space-1'],
      ['clear', 'space-3'],
    ]);
  });
});
