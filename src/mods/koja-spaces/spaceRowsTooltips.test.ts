import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { SpaceInfo } from 'herdr';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { drawn, drawnTooltips } from '../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../tests/moduleFakes.ts';
import { pullFacts } from '../../../tests/pullFacts.ts';
import { placeOf, repositoryOf, worktreeOf } from '../../data/gitIdentity.ts';
import type { StackNeed } from '../../data/pullNeeds.ts';
import type { Pull } from '../../data/pulls.ts';
import type { GitInfo, ListedSpace } from './tree.ts';

interface RowStateLike {
  drag: { source: string | null; over: string | null };
  refused: string | null;
  cursor: string | null;
  age: string | null;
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
    pull: Pull | null,
    ticketTitle: null,
    projectName: null,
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

const listedSpace = (): ListedSpace => {
  const space: SpaceInfo = {
    id: 'a',
    index: 1,
    name: 'login',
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

const ownPull = pullFacts({ number: 505, headRefName: 'feature-login' });

const stateWith = (needPull: number): RowStateLike => ({
  drag: { source: null, over: null },
  refused: null,
  cursor: null,
  age: null,
  title: 'login',
  need: 'failing',
  needPull,
  failed: false,
  progress: null,
  card: null,
  cardClosedFor: null,
  setCardClosed: () => undefined,
  links: { ticket: null, pull: null, branch: null },
  interaction: { kind: 'select', select: () => undefined },
});

const tooltipsOf = (needPull: number): string[] => {
  const element = loaded.row(listedSpace(), ['a'], stateWith(needPull), ownPull, null, null);
  const workSlot = element.kids.at(-1);

  return workSlot === undefined ? [] : drawnTooltips(workSlot);
};

describe('row work mark tooltip', () => {
  test('a need from a lower stack PR says Stack before that PR', () => {
    expect(tooltipsOf(503)).toEqual(['Stack: #503 · CI failing']);
  });

  test("a need from the row's own PR names the PR alone", () => {
    expect(tooltipsOf(505)).toEqual(['#505 · CI failing']);
  });
});
