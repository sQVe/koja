import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { SpaceInfo } from 'herdr';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { drawn, drawnIcons, drawnTooltips } from '../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../tests/moduleFakes.ts';
import { pullFacts } from '../../../tests/pullFacts.ts';
import { placeOf, repositoryOf, worktreeOf } from '../../data/gitIdentity.ts';
import type { Pull } from '../../data/pulls.ts';
import type { WatchAction } from '../../kit/space/watches.ts';
import type { Project } from './projects.ts';
import type { GitInfo, ListedSpace } from './tree.ts';

interface RowStateLike {
  drag: { source: string | null; over: string | null };
  refused: string | null;
  cursor: string | null;
  age: string | null;
  watch: WatchAction | null;
  title: string;
  need: 'merge' | null;
  needPull: number | null;
  failed: boolean;
  progress: null;
  card: null;
  cardClosedFor: string | null;
  setCardClosed: () => void;
  links: { ticket: null; pull: null; branch: null };
  interaction: { kind: 'select'; select: () => void };
}

interface HeaderStateLike extends Omit<
  RowStateLike,
  | 'title'
  | 'need'
  | 'needPull'
  | 'failed'
  | 'progress'
  | 'card'
  | 'cardClosedFor'
  | 'setCardClosed'
  | 'links'
  | 'interaction'
> {
  hovered: string | null;
  onHover: () => void;
  toggleFold: () => void;
  reorder: { start: () => void; move: () => void; drop: () => void };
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
  'statusMark',
  'text',
  'textRole',
  'theme',
  'watchMark',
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
    state: HeaderStateLike,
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
  linked: false,
};

const listedSpace = (id = 'a', branch = 'feature-login'): ListedSpace => {
  const space: SpaceInfo = {
    id,
    index: 1,
    name: 'login',
    named: true,
    folder: '/code/koja',
    machine: null,
    branch,
    active: false,
    status: 'idle',
    tabs: [],
  };

  return {
    space,
    git: { ...git, branch },
    status: 'idle',
    place: placeOf(null, '/code/koja'),
  };
};

const ownPull = pullFacts({ number: 505, headRefName: 'feature-login' });

const stateWith = (watch: WatchAction | null): RowStateLike => ({
  drag: { source: null, over: null },
  refused: null,
  cursor: null,
  age: null,
  watch,
  title: 'login',
  need: 'merge',
  needPull: 505,
  failed: false,
  progress: null,
  card: null,
  cardClosedFor: null,
  setCardClosed: () => undefined,
  links: { ticket: null, pull: null, branch: null },
  interaction: { kind: 'select', select: () => undefined },
});

const rowOf = (watch: WatchAction | null): DrawnElement =>
  loaded.row(listedSpace(), ['a'], stateWith(watch), ownPull, null, null);

const mainSpace = listedSpace('main', 'main');

const projectOf = (): Project => ({
  key: git.repo.key,
  name: 'koja',
  machine: null,
  git: mainSpace.git,
  main: mainSpace,
  spaces: [],
  folded: false,
  hidden: 0,
});

const headerStateWith = (watch: WatchAction | null): HeaderStateLike => ({
  drag: { source: null, over: null },
  refused: null,
  cursor: null,
  age: null,
  watch,
  hovered: null,
  onHover: () => undefined,
  toggleFold: () => undefined,
  reorder: { start: () => undefined, move: () => undefined, drop: () => undefined },
});

const headerOf = (watch: WatchAction | null): DrawnElement =>
  loaded.headerRow(projectOf(), mainSpace, ['main'], headerStateWith(watch));

describe('row watch mark', () => {
  test('a watched row draws the eye after its work icon', () => {
    const icons = drawnIcons(rowOf('merge'));

    expect(icons).toContain('eye.svg');
    expect(icons.indexOf('eye.svg')).toBeGreaterThan(icons.indexOf('git-merge.svg'));
  });

  test('a row without a watch draws no eye', () => {
    expect(drawnIcons(rowOf(null))).not.toContain('eye.svg');
  });

  test.each([
    ['notify', 'When ready to merge: notify'],
    ['merge', 'When ready to merge: merge'],
    ['tell', 'When ready to merge: tell the agent'],
  ] as const)('a %s watch names its action in the eye tooltip', (watch, tooltip) => {
    expect(drawnTooltips(rowOf(watch))).toContain(tooltip);
  });

  test('a watched project header draws the eye as well', () => {
    expect(drawnIcons(headerOf('notify'))).toContain('eye.svg');
    expect(drawnIcons(headerOf(null))).not.toContain('eye.svg');
  });
});
