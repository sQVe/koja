import { describe, expect, test } from 'bun:test';

import {
  emptySpaceWatches,
  readSpaceWatches,
  spaceWatchesKey,
  watchActionAt,
  watchAt,
  withWatch,
  writeSpaceWatches,
} from './watches.ts';

const storeOf =
  (value: unknown): ((key: string) => unknown) =>
  (key: string) =>
    key === spaceWatchesKey ? value : undefined;

const merge = { pull: 505, action: 'merge' } as const;

describe('space watches', () => {
  test('reads a space watch by its space id', () => {
    const watches = readSpaceWatches(storeOf({ version: 1, watches: { 'space-1': merge } }));

    expect(watchAt(watches, 'space-1')).toEqual(merge);
    expect(watchAt(watches, 'space-2')).toBeNull();
  });

  test('surfaces a watch action only for the pull the watch was set on', () => {
    const watches = readSpaceWatches(storeOf({ version: 1, watches: { 'space-1': merge } }));

    expect(watchActionAt(watches, 'space-1', 505)).toBe('merge');
    expect(watchActionAt(watches, 'space-1', 506)).toBeNull();
    expect(watchActionAt(watches, 'space-2', 505)).toBeNull();
  });

  test('reads no watch from a missing store', () => {
    expect(readSpaceWatches(storeOf(undefined))).toEqual(emptySpaceWatches());
  });

  test('reads no watch from another version', () => {
    expect(readSpaceWatches(storeOf({ version: 2, watches: { 'space-1': merge } }))).toEqual(
      emptySpaceWatches(),
    );
  });

  test.each([
    ['a pull that is not a whole number', { pull: 5.5, action: 'merge' }],
    ['a pull that is not positive', { pull: 0, action: 'merge' }],
    ['an unknown action', { pull: 505, action: 'close' }],
    ['an extra field', { pull: 505, action: 'merge', space: 'space-2' }],
    ['a missing action', { pull: 505 }],
  ])('drops a watch with %s', (_name, watch) => {
    const watches = readSpaceWatches(
      storeOf({ version: 1, watches: { 'space-1': watch, 'space-2': merge } }),
    );

    expect(watchAt(watches, 'space-1')).toBeNull();
    expect(watchAt(watches, 'space-2')).toEqual(merge);
  });

  test('sets a space watch and replaces the watch the space already holds', () => {
    const first = withWatch(emptySpaceWatches(), 'space-1', { pull: 505, action: 'notify' });
    const second = withWatch(first, 'space-1', { pull: 506, action: 'tell' });

    expect(watchAt(second, 'space-1')).toEqual({ pull: 506, action: 'tell' });
    expect(Object.keys(second.watches)).toEqual(['space-1']);
  });

  test('clears one space watch and keeps the others', () => {
    const first = withWatch(emptySpaceWatches(), 'space-1', merge);
    const second = withWatch(first, 'space-2', { pull: 506, action: 'notify' });
    const cleared = withWatch(second, 'space-1', null);

    expect(watchAt(cleared, 'space-1')).toBeNull();
    expect(watchAt(cleared, 'space-2')).toEqual({ pull: 506, action: 'notify' });
  });

  test('writes the key the spaces mod reads', () => {
    const writes: { key: string; value: unknown }[] = [];

    writeSpaceWatches(
      {
        get: storeOf(undefined),
        set: (key, value) => {
          writes.push({ key, value });
        },
      },
      withWatch(emptySpaceWatches(), 'space-1', merge),
    );

    expect(writes).toEqual([
      { key: spaceWatchesKey, value: { version: 1, watches: { 'space-1': merge } } },
    ]);
  });
});
