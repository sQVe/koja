import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { SpaceInfo, Status } from 'herdr';

import {
  click,
  clickablesWithText,
  descendants,
  drawn,
  drawnIcons,
  drawnTexts,
  drawnTree,
  elementsWithStyle,
  numberStyle,
} from '../../../../tests/drawn.ts';
import type { DrawnElement } from '../../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../../tests/moduleFakes.ts';
import type { DataState } from '../../../data/consumer.ts';
import { placeOf, repositoryOf, worktreeOf } from '../../../data/gitIdentity.ts';
import type { StackNeed } from '../../../data/pullNeeds.ts';
import type { Facts } from '../../../data/snapshot.ts';
import { emptyFacts, snapshotVersion } from '../../../data/snapshot.ts';
import { sidebarSize } from '../../../kit/size.ts';
import { gitInfoAt } from '../gitFacts.ts';
import type { InboxGroup } from '../inbox.ts';
import { inboxGroups } from '../inbox.ts';
import { listModelOf } from '../listModel.ts';
import type { FailedRead } from '../listModel.ts';
import type { ShownRow } from '../projects.ts';
import { noFolds } from '../projects.ts';
import type { GitInfo, ListedSpace } from '../tree.ts';

interface InboxRowsHostLike {
  groups: InboxGroup[];
  loading: boolean;
  failed: FailedRead[];
  retry: (git: GitInfo) => void;
  draw: (row: ListedSpace, project: string) => unknown;
}

const themeColors = {
  foreground: '#111111',
  muted: '#222222',
  dim: '#666666',
};

Object.assign(globalThis, { kojaModName: 'koja' });

await mock.module('gpui-base', () =>
  gpuiBaseFake({ h_flex: () => drawn(), v_flex: () => drawn() }),
);

await mock.module('gpui-kit', () =>
  gpuiKitFake({ div: () => drawn(), svg: (path: string) => drawn(path) }),
);

await mock.module('herdr', () => herdrFake({ theme: () => themeColors }));

const kitParts = ['button', 'sectionHeader', 'size', 'stateLine', 'text', 'textRole', 'theme'];

const kitFake = await realKitIndexFake(kitParts);

await mock.module('../../../kit/index.ts', () => kitFake);

const modulePath = './inboxRows.ts';

const loaded = (await import(modulePath)) as {
  inboxRows: (host: InboxRowsHostLike) => DrawnElement[];
};

afterAll(() => {
  mock.restore();
});

const listed = (id: string, status: Status | null): ShownRow => {
  const space: SpaceInfo = {
    id,
    index: 1,
    name: id,
    named: false,
    folder: `/code/${id}`,
    machine: null,
    branch: null,
    active: false,
    status,
    tabs: [],
  };

  return {
    row: { space, git: null, status, place: placeOf(space.machine, space.folder) },
    project: 'koja',
  };
};

const needOf = (row: ListedSpace): StackNeed | null =>
  row.space.id.startsWith('pull') ? 'failing' : null;

const groupsOf = (rows: ShownRow[]): InboxGroup[] => inboxGroups(rows, needOf);

const drawRow = (row: ListedSpace, project: string): DrawnElement => {
  const element = drawn();

  element.texts.push(`space-${row.space.id}`, project);

  return element;
};

const gitOf = (name: string): GitInfo => ({
  branch: null,
  worktreeKey: name,
  repo: repositoryOf(null, `/code/${name}/.git`),
  root: `/code/${name}`,
  linked: false,
});

const failedOf = (name: string): FailedRead => ({ git: gitOf(name), name });

const checkoutWorktree = worktreeOf(null, '/code/checkout');
const linkedWorktree = worktreeOf(null, '/code/checkout-wt');
const otherWorktree = worktreeOf(null, '/code/elsewhere');
const checkoutRepository = repositoryOf(null, '/code/elsewhere.git');
const otherRepository = repositoryOf(null, '/code/elsewhere/.git');

const failedCheckouts = (): Facts => ({
  ...emptyFacts(),
  git: {
    places: {
      [placeOf(null, '/code/checkout-wt').key]: {
        kind: 'repository',
        worktree: linkedWorktree.key,
      },
      [placeOf(null, '/code/checkout').key]: { kind: 'repository', worktree: checkoutWorktree.key },
      [placeOf(null, '/code/elsewhere').key]: { kind: 'repository', worktree: otherWorktree.key },
    },
    worktrees: {
      [checkoutWorktree.key]: {
        repository: checkoutRepository,
        root: '/code/checkout',
        branch: 'main',
        linked: false,
        bare: false,
      },
      [linkedWorktree.key]: {
        repository: checkoutRepository,
        root: '/code/checkout-wt',
        branch: 'me-1-one',
        linked: true,
        bare: false,
      },
      [otherWorktree.key]: {
        repository: otherRepository,
        root: '/code/elsewhere',
        branch: 'main',
        linked: false,
        bare: false,
      },
    },
  },
  pulls: {
    [checkoutRepository.key]: { pulls: [], failed: true },
    [otherRepository.key]: { pulls: [], failed: true },
  },
});

const stateOfFacts = (facts: Facts): DataState => ({
  kind: 'live',
  snapshot: { version: snapshotVersion, revision: 1, facts },
  owner: 'window-a',
  generation: 1,
  heartbeatAt: 0,
  staleAt: 30_000,
});

const listedAt = (state: DataState, id: string, folder: string): ListedSpace => {
  const space: SpaceInfo = {
    id,
    index: 1,
    name: id,
    named: false,
    folder,
    machine: null,
    branch: null,
    active: false,
    status: null,
    tabs: [],
  };

  const place = placeOf(null, folder);

  return { space, git: gitInfoAt(state, place) ?? null, status: null, place };
};

const hostOf = (overrides: Partial<InboxRowsHostLike>): InboxRowsHostLike => ({
  groups: [],
  loading: false,
  failed: [],
  retry: () => undefined,
  draw: drawRow,
  ...overrides,
});

const rowsOf = (overrides: Partial<InboxRowsHostLike>): DrawnElement[] =>
  loaded.inboxRows(hostOf(overrides));

describe('inboxRows', () => {
  test('draws the loading row while no group shows and the mod is loading', () => {
    expect(drawnTexts(drawnTree(rowsOf({ loading: true })))).toContain('Loading…');
  });

  test('draws nothing while no group shows and nothing waits', () => {
    expect(rowsOf({ loading: false })).toEqual([]);
  });

  test('puts a gap between groups and none before the first', () => {
    const groups = groupsOf([listed('ask', 'blocked'), listed('quiet', 'done')]);
    const rows = rowsOf({ groups });

    expect(drawnTexts(rows[0] as DrawnElement)).toContain('Agent asks');
    expect(drawnTexts(rows[1] as DrawnElement)).toContain('space-ask');
    expect(drawnTexts(rows[2] as DrawnElement)).toEqual([]);
    expect(drawnTexts(rows[3] as DrawnElement)).toContain('Quiet');
    expect(drawnTexts(rows[4] as DrawnElement)).toContain('space-quiet');
  });

  test('draws the PR needs you group for a row with a pull need', () => {
    const groups = groupsOf([listed('pull-one', 'idle')]);
    const rows = rowsOf({ groups });

    expect(drawnTexts(rows[0] as DrawnElement)).toContain('PR needs you');
    expect(drawnTexts(rows[0] as DrawnElement)).toContain('1');
    expect(drawnTexts(rows[1] as DrawnElement)).toContain('space-pull-one');
  });

  test('a failed PR read draws one line above the first group', () => {
    const groups = groupsOf([listed('ask', 'blocked'), listed('quiet', 'done')]);
    const rows = rowsOf({ groups, failed: [failedOf('koja')] });
    const line = 'Could not read PRs for koja. Showing the last known facts.';
    const lines = drawnTexts(drawnTree(rows)).filter((text) => text === line);

    expect(drawnTexts(rows[0] as DrawnElement)).toContain(line);
    expect(drawnIcons(rows[0] as DrawnElement)).toEqual(['circle-alert.svg']);
    expect(drawnTexts(rows[1] as DrawnElement)).toContain('Agent asks');
    expect(lines).toHaveLength(1);
  });

  test('a failed read line names the failed project', () => {
    const groups = groupsOf([listed('ask', 'blocked')]);
    const rows = rowsOf({ groups, failed: [failedOf('stack-repo')] });

    expect(drawnTexts(rows[0] as DrawnElement)).toContain(
      'Could not read PRs for stack-repo. Showing the last known facts.',
    );
  });

  test('a failed read names a linked worktree by its project, not its git folder', () => {
    const state = stateOfFacts(failedCheckouts());

    const inboxSpaces = [
      listedAt(state, 'linked', '/code/checkout-wt'),
      listedAt(state, 'checkout', '/code/checkout'),
      listedAt(state, 'elsewhere', '/code/elsewhere'),
    ];

    const model = listModelOf({
      state,
      listed: inboxSpaces,
      folds: noFolds,
      view: 'inbox',
      lastNeeds: new Map(),
    });

    if (model.view !== 'inbox') {
      throw new Error('The Inbox view draws a Projects model.');
    }

    const rows = rowsOf({ groups: model.groups, failed: model.failed });

    expect(drawnTexts(rows[0] as DrawnElement)).toContain(
      'Could not read PRs for checkout, elsewhere. Showing the last known facts.',
    );
  });

  test('a failed read line names every failed project, joined with commas', () => {
    const groups = groupsOf([listed('ask', 'blocked')]);
    const rows = rowsOf({ groups, failed: [failedOf('koja'), failedOf('tikk')] });

    expect(drawnTexts(rows[0] as DrawnElement)).toContain(
      'Could not read PRs for koja, tikk. Showing the last known facts.',
    );
  });

  test('a failed read line starts at the group header text, out of the mark column', () => {
    const groups = groupsOf([listed('ask', 'blocked')]);
    const tree = drawnTree(rowsOf({ groups, failed: [failedOf('koja')] }));

    const line = elementsWithStyle(tree, 'pl').find((part) =>
      drawnTexts(part).includes('Could not read PRs for koja. Showing the last known facts.'),
    );

    if (line === undefined) {
      throw new Error('The tree draws no failed read line.');
    }

    expect(numberStyle(line, 'pl')).toBe(sidebarSize.rowContentInset);
  });

  test('one Retry asks for every failed repository', () => {
    const groups = groupsOf([listed('ask', 'blocked')]);
    const retried: string[] = [];

    const tree = drawnTree(
      rowsOf({
        groups,
        failed: [failedOf('koja'), failedOf('tikk')],
        retry: (git) => {
          retried.push(git.repo.key);
        },
      }),
    );

    click(clickablesWithText(tree, 'Retry')[0] as DrawnElement);

    expect(retried).toEqual([gitOf('koja').repo.key, gitOf('tikk').repo.key]);
  });

  test('a read that did not fail draws no line', () => {
    const groups = groupsOf([listed('ask', 'blocked')]);
    const texts = drawnTexts(drawnTree(rowsOf({ groups })));

    expect(texts.filter((text) => text.startsWith('Could not read PRs'))).toEqual([]);
  });

  test('draws the group count in the dim detail color', () => {
    const groups = groupsOf([listed('first', 'done'), listed('second', 'done')]);
    const header = rowsOf({ groups })[0] as DrawnElement;

    const count = descendants(header).find((part) => part.texts.includes('2'));

    expect(count?.textColors).toEqual([themeColors.dim]);
  });
});
