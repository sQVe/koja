import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { SpaceInfo, Status } from 'herdr';

import type { DrawnElement } from '../../../tests/drawn.ts';
import {
  drawn,
  drawnTexts,
  elementsWithStyle,
  elementWithIcon,
  textColorOf,
} from '../../../tests/drawn.ts';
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
import { controlSize } from '../../kit/size.ts';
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

const ownPull = pullFacts({ number: 505, headRefName: 'feature-login' });

const stateWith = (failed: boolean, age: string | null = null, needPull = 503): RowStateLike => ({
  drag: { source: null, over: null },
  refused: null,
  cursor: null,
  age,
  title: 'login',
  need: 'failing',
  needPull,
  failed,
  progress: null,
  card: null,
  cardClosedFor: null,
  setCardClosed: () => undefined,
  links: { ticket: null, pull: null, branch: null },
  interaction: { kind: 'select', select: () => undefined },
});

const rowOf = (failed: boolean, needPull = 503): DrawnElement =>
  loaded.row(listedSpace('idle'), ['a'], stateWith(failed, null, needPull), ownPull, null, null);

const rowWithProjectOf = (failed: boolean, age: string | null = null): DrawnElement =>
  loaded.row(listedSpace('idle'), ['a'], stateWith(failed, age), ownPull, null, 'koja');

const titleFloorOf = (failed: boolean): unknown =>
  elementsWithStyle(rowWithProjectOf(failed), 'flex_1')[0]?.styles['min_w']?.[0];

describe('row PR facts', () => {
  test('a row with a need names the raising PR after its work mark', () => {
    const end = rowOf(false, 505).kids.at(-1) as DrawnElement;

    expect(drawnTexts(end)).toEqual(['#505']);
    expect(textColorOf(end, '#505')).toBe(themeColors.dim);
    expect(elementWithIcon(end, 'circle-x.svg')).toBeNull();
  });

  test("a row whose need comes from another PR says the number is the stack's", () => {
    const end = rowOf(false, 503).kids.at(-1) as DrawnElement;

    expect(drawnTexts(end)).toEqual(['Stack #503']);
    expect(textColorOf(end, 'Stack #503')).toBe(themeColors.dim);
  });

  test("a failed row whose need comes from another PR says the stack's number in muted ink", () => {
    const end = rowOf(true, 503).kids.at(-1) as DrawnElement;

    expect(drawnTexts(end)).toEqual(['Stack #503']);
    expect(textColorOf(end, 'Stack #503')).toBe(themeColors.muted);
  });

  test('a failed row whose need is its own names its own PR in muted ink', () => {
    const end = rowOf(true, 505).kids.at(-1) as DrawnElement;

    expect(drawnTexts(end)).toEqual(['#505']);
    expect(textColorOf(end, '#505')).toBe(themeColors.muted);
  });

  test('a failed row drops its title floor, and a row whose read worked keeps it', () => {
    expect(titleFloorOf(true)).toBe(0);
    expect(titleFloorOf(false)).toBe(controlSize.rowLabelMinWidth);
  });

  test('a failed Inbox row drops its project name and age, and a working read keeps both', () => {
    const failed = drawnTexts(rowWithProjectOf(true, '5m'));

    expect(failed).not.toContain('koja');
    expect(failed).not.toContain('5m');

    const working = drawnTexts(rowWithProjectOf(false, '5m'));

    expect(working).toContain('koja');
    expect(working).toContain('5m');
  });

  test('a failed Projects row keeps its age', () => {
    const row = loaded.row(listedSpace('idle'), ['a'], stateWith(true, '5m'), null, null, null);

    expect(drawnTexts(row)).toContain('5m');
  });
});
