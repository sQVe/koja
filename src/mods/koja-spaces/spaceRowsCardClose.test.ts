import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { SpaceInfo } from 'herdr';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { drawn, hoverOut } from '../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../tests/moduleFakes.ts';
import { placeOf, repositoryOf, worktreeOf } from '../../data/gitIdentity.ts';
import type { GitInfo, ListedSpace } from './tree.ts';

interface RowStateLike {
  drag: { source: string | null; over: string | null };
  refused: string | null;
  cursor: string | null;
  age: string | null;
  title: string;
  need: null;
  needPull: null;
  failed: boolean;
  progress: null;
  card: null;
  cardClosedFor: string | null;
  setCardClosed: (id: string, closed: boolean, cx: unknown) => void;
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

const listedSpace = (id: string): ListedSpace => {
  const space: SpaceInfo = {
    id,
    index: 1,
    name: `name-${id}`,
    named: true,
    folder: '/code/koja',
    machine: null,
    branch: 'feature-login',
    active: false,
    status: 'idle',
    tabs: [],
  };

  return { space, git, status: 'idle', place: placeOf(null, '/code/koja') };
};

const stateWith = (
  cardClosedFor: string | null,
  setCardClosed: RowStateLike['setCardClosed'],
): RowStateLike => ({
  drag: { source: null, over: null },
  refused: null,
  cursor: null,
  age: null,
  title: 'login',
  need: null,
  needPull: null,
  failed: false,
  progress: null,
  card: null,
  cardClosedFor,
  setCardClosed,
  links: { ticket: null, pull: null, branch: null },
  interaction: { kind: 'select', select: () => undefined },
});

const rowOf = (state: RowStateLike, id: string): DrawnElement =>
  loaded.row(listedSpace(id), ['a', 'b'], state, null, null, null);

describe('row card close', () => {
  test('the pointer leaving a row reports its own hover-out', () => {
    const closed: unknown[] = [];

    const state = stateWith('b', (id, isClosed) => {
      closed.push([id, isClosed]);
    });

    hoverOut(rowOf(state, 'a'), {});

    expect(closed).toEqual([['a', false]]);
  });

  test('the pointer leaving the closed row reopens its card', () => {
    const closed: unknown[] = [];

    const state = stateWith('b', (id, isClosed) => {
      closed.push([id, isClosed]);
    });

    hoverOut(rowOf(state, 'b'), {});

    expect(closed).toEqual([['b', false]]);
  });
});
