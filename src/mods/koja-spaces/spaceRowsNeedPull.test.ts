import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { SpaceInfo, Status } from 'herdr';

import type { DrawnElement } from '../../../tests/drawn.ts';
import {
  drawn,
  drawnTexts,
  elementsWithStyle,
  elementWithIcon,
  elementWithText,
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
import { controlSize, detailYield } from '../../kit/size.ts';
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

const stateWith = (
  failed: boolean,
  age: string | null = null,
  needPull = 503,
  progress: { merged: number; total: number } | null = null,
): RowStateLike => ({
  drag: { source: null, over: null },
  refused: null,
  cursor: null,
  age,
  watch: null,
  title: 'login',
  need: 'failing',
  needPull,
  failed,
  progress,
  card: null,
  cardClosedFor: null,
  setCardClosed: () => undefined,
  links: { ticket: null, pull: null, branch: null },
  interaction: { kind: 'select', select: () => undefined },
});

const rowOf = (failed: boolean, needPull = 503): DrawnElement =>
  loaded.row(listedSpace('idle'), ['a'], stateWith(failed, null, needPull), ownPull, null, null);

const rowWithProjectOf = (
  failed: boolean,
  age: string | null = null,
  progress: { merged: number; total: number } | null = null,
): DrawnElement =>
  loaded.row(
    listedSpace('idle'),
    ['a'],
    stateWith(failed, age, 503, progress),
    ownPull,
    null,
    'koja',
  );

const labelFloorOf = (row: DrawnElement): unknown =>
  elementsWithStyle(row, 'flex_1')[0]?.styles['min_w']?.[0];

const floorWithFactsOf = (facts: Partial<RowStateLike>): unknown =>
  labelFloorOf(
    loaded.row(
      listedSpace('idle'),
      ['a'],
      { ...stateWith(false), need: null, needPull: null, ...facts },
      ownPull,
      null,
      'koja',
    ),
  );

const compactFloors: [string, Partial<RowStateLike>][] = [
  ['an age', { age: '4m' }],
  ['a progress count', { progress: { merged: 1, total: 3 } }],
  ['a work need', { need: 'failing' }],
  ['a watch', { watch: 'merge' }],
];

const projectRowTitleFloorOf = (failed: boolean): unknown => labelFloorOf(rowOf(failed));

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

  test("an Inbox row names only the stack's number, because its work mark says it is the stack's", () => {
    const end = rowWithProjectOf(false).kids.at(-1) as DrawnElement;

    expect(drawnTexts(end)).toEqual(['#503']);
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

  test('a failed Inbox row keeps a narrow title floor, and a working one keeps the wide floor', () => {
    expect(floorWithFactsOf({ failed: true })).toBe(controlSize.inboxRowLabelMinWidth);
    expect(floorWithFactsOf({})).toBe(controlSize.rowLabelMinWidth);
  });

  test.each(compactFloors)(
    'a working Inbox row whose end draws %s keeps the narrow title floor',
    (_label, facts) => {
      expect(floorWithFactsOf(facts)).toBe(controlSize.inboxRowLabelMinWidth);
    },
  );

  test('a row cuts its stack number in the middle instead of clipping it at the edge', () => {
    const end = rowOf(false, 503).kids.at(-1) as DrawnElement;

    expect(end.styles['min_w']).toEqual([0]);
    expect(end.styles['flex_shrink']).toEqual([detailYield]);
    expect(end.styles['truncate']).toEqual([]);
    expect(end.styles['text_ellipsis_middle']).toEqual([]);
  });

  test('an Inbox row cuts its age instead of pushing the row past the edge', () => {
    const age = elementWithText(rowWithProjectOf(false, '4m'), '4m');

    expect(age?.styles['min_w']).toEqual([0]);
    expect(age?.styles['truncate']).toEqual([]);
  });

  test('a failed Projects row keeps no title floor', () => {
    expect(projectRowTitleFloorOf(true)).toBe(0);
  });

  test('a failed Inbox row restores its project name and age and drops its progress', () => {
    const failed = drawnTexts(rowWithProjectOf(true, '5m', { merged: 1, total: 3 }));

    expect(failed).toContain('koja');
    expect(failed).toContain('5m');
    expect(failed).not.toContain('1/3');

    const working = drawnTexts(rowWithProjectOf(false, '5m', { merged: 1, total: 3 }));

    expect(working).toContain('koja');
    expect(working).toContain('5m');
    expect(working).toContain('1/3');
  });

  test('a failed Projects row keeps its age and progress', () => {
    const row = loaded.row(
      listedSpace('idle'),
      ['a'],
      stateWith(true, '5m', 503, { merged: 1, total: 3 }),
      null,
      null,
      null,
    );

    expect(drawnTexts(row)).toContain('5m');
    expect(drawnTexts(row)).toContain('1/3');
  });
});
