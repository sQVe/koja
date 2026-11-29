import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { SpaceInfo } from 'herdr';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { drawn, drawnTooltips, elementWithText } from '../../../tests/drawn.ts';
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
import type { WatchAction } from '../../kit/space/watches.ts';
import type { Project } from './projects.ts';
import type { GitInfo, ListedSpace } from './tree.ts';

interface StackCardModelLike {
  title: string;
  project: string;
  pulls: never[];
  total: number;
}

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
  card: StackCardModelLike | null;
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
  'projectHeader',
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
  headerRow: (
    project: Project,
    main: ListedSpace,
    ids: readonly string[],
    state: unknown,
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

const card: StackCardModelLike = {
  title: 'Stack',
  project: 'koja',
  pulls: [],
  total: 0,
};

const stateWith = (needPull: number, rowCard: StackCardModelLike | null = null): RowStateLike => ({
  drag: { source: null, over: null },
  refused: null,
  cursor: null,
  age: null,
  watch: null,
  title: 'login',
  need: 'failing',
  needPull,
  failed: false,
  progress: null,
  card: rowCard,
  cardClosedFor: null,
  setCardClosed: () => undefined,
  links: { ticket: null, pull: null, branch: null },
  interaction: { kind: 'select', select: () => undefined },
});

const tooltipsOf = (needPull: number): string[] => {
  const element = loaded.row(listedSpace(), ['a'], stateWith(needPull), ownPull, null, null);
  const workSlot = element.kids.findLast((kid) => drawnTooltips(kid).length > 0);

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

const titleTooltipOf = (rowCard: StackCardModelLike | null): string | null | undefined => {
  const element = loaded.row(listedSpace(), ['a'], stateWith(505, rowCard), ownPull, null, null);

  return elementWithText(element, 'login')?.tooltipText;
};

describe('row title tooltip', () => {
  test('a row with a stack card draws no title tooltip', () => {
    expect(titleTooltipOf(card)).toBeNull();
  });

  test('a row without a card keeps its full title as a tooltip', () => {
    expect(titleTooltipOf(null)).toBe('login');
  });
});

describe('row project tooltip', () => {
  test('an Inbox row gives its cut project name as a tooltip', () => {
    const element = loaded.row(
      listedSpace(),
      ['a'],
      stateWith(505),
      ownPull,
      null,
      'stack-repo-with-a-long-name',
    );

    const project = elementWithText(element, 'stack-repo-with-a-long-name');

    expect(project?.tooltipText).toBe('stack-repo-with-a-long-name');
  });

  test('a project header gives its full project name as a tooltip', () => {
    const main = listedSpace();

    const project: Project = {
      key: 'koja',
      name: 'stack-repo-with-a-long-name',
      machine: null,
      git,
      main,
      spaces: [],
      folded: false,
      hidden: 0,
    };

    const state = {
      drag: { source: null, over: null },
      refused: null,
      cursor: null,
      age: null,
      hovered: null,
      onHover: () => undefined,
      toggleFold: () => undefined,
      reorder: { start: () => undefined, move: () => undefined, drop: () => undefined },
      links: { ticket: null, pull: null, branch: null },
    };

    expect(drawnTooltips(loaded.headerRow(project, main, ['a'], state))).toEqual([
      'stack-repo-with-a-long-name',
    ]);
  });
});
