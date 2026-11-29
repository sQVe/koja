import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { SpaceInfo, Status } from 'herdr';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { drawn, drawnIcons, elementWithIcon, textColorOf } from '../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../tests/moduleFakes.ts';
import { placeOf, repositoryOf, worktreeOf } from '../../data/gitIdentity.ts';
import type { StackNeed } from '../../data/pullNeeds.ts';
import type { WatchAction } from '../../kit/space/watches.ts';
import type { GitInfo, ListedSpace } from './tree.ts';

interface RowStateLike {
  drag: { source: string | null; over: string | null };
  refused: string | null;
  cursor: string | null;
  age: string | null;
  watch: WatchAction | null;
  title: string;
  need: StackNeed | null;
  needPull: number | null;
  failed: boolean;
  progress: { merged: number; total: number } | null;
  card: null;
  cardClosedFor: string | null;
  setCardClosed: () => void;
  links: { ticket: null; pull: null; branch: null };
  interaction: { kind: 'select'; select: () => void };
}

const themeColors = {
  accent: '#000000',
  ansi3: '#333333',
  blocked: '#444444',
  border: '#888888',
  dim: '#666666',
  done: '#555555',
  foreground: '#111111',
  hover: '#999999',
  muted: '#222222',
  selected: '#777777',
};

Object.assign(globalThis, { kojaModName: 'koja' });

await mock.module('gpui-base', () =>
  gpuiBaseFake({ h_flex: () => drawn(), v_flex: () => drawn() }),
);

await mock.module('gpui-kit', () =>
  gpuiKitFake({ div: () => drawn(), svg: (path: string) => drawn(path) }),
);

await mock.module('herdr', () => herdrFake({ theme: () => themeColors }));

const kitParts = [
  'icon',
  'listRow',
  'size',
  'stackProgress',
  'statusMark',
  'text',
  'textRole',
  'theme',
  'workIcon',
];

await mock.module('../../kit/index.ts', () => realKitIndexFake(kitParts));

const loaded = (await import('./spaceRows.ts')) as unknown as {
  row: (
    row: ListedSpace,
    ids: readonly string[],
    state: RowStateLike,
    pull: null,
    ticketTitle: null,
    projectName: string | null,
  ) => DrawnElement;
};

afterAll(() => {
  mock.restore();
});

const git: GitInfo = {
  branch: 'feature-login',
  worktreeKey: worktreeOf(null, '/code/koja').key,
  repo: repositoryOf(null, '/code/koja/.git'),
  root: '/code/koja',
  linked: true,
};

const listedSpace = (status: Status | null): ListedSpace => {
  const space: SpaceInfo = {
    id: 'a',
    index: 1,
    name: 'login',
    named: true,
    folder: '/code/koja',
    machine: null,
    branch: 'feature-login',
    active: false,
    status,
    tabs: [],
  };

  return { space, git, status, place: placeOf(null, '/code/koja') };
};

const stateWith = (failed: boolean): RowStateLike => ({
  drag: { source: null, over: null },
  refused: null,
  cursor: null,
  age: null,
  watch: null,
  title: 'login',
  need: 'failing',
  needPull: 42,
  failed,
  progress: { merged: 1, total: 3 },
  card: null,
  cardClosedFor: null,
  setCardClosed: () => undefined,
  links: { ticket: null, pull: null, branch: null },
  interaction: { kind: 'select', select: () => undefined },
});

const rowOf = (failed: boolean): DrawnElement =>
  loaded.row(listedSpace('idle'), ['a'], stateWith(failed), null, null, null);

const workMarkOf = (row: DrawnElement): DrawnElement | undefined =>
  elementWithIcon(row, 'circle-x.svg') ?? undefined;

describe('row with facts from a failed PR read', () => {
  test('draws its work mark in muted ink while the title keeps the foreground', () => {
    const row = rowOf(true);
    const markInk = workMarkOf(row)?.textColors.at(-1);

    expect(markInk).toBe(themeColors.muted);
    expect(drawnIcons(row)).toContain('circle-x.svg');
    expect(textColorOf(row, 'login')).toBe(themeColors.foreground);
  });

  test('draws its stack count in muted ink', () => {
    const count = textColorOf(rowOf(true), '1/3');

    expect(count).toBe(themeColors.muted);
  });

  test('draws its facts in their own ink when the read worked', () => {
    const row = rowOf(false);
    const count = textColorOf(row, '1/3');
    const markInk = workMarkOf(row)?.textColors.at(-1);

    expect(markInk).toBe(themeColors.blocked);
    expect(count).toBe(themeColors.dim);
    expect(textColorOf(row, 'login')).toBe(themeColors.foreground);
  });
});
