import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { rightPress, rightPressAt } from '../../../tests/drawn.ts';
import type { FakeView } from '../../../tests/kojaSpacesView.ts';
import {
  loadView,
  resetKojaSpaces,
  restoreKojaSpaces,
  setupKojaSpaces,
  showFacts,
  space,
  state,
  storedFacts,
} from '../../../tests/kojaSpacesView.ts';
import { pullFacts, readyPull } from '../../../tests/pullFacts.ts';
import { stacksOf } from '../../../tests/stackFixtures.ts';
import { rowOf, topCheckout, trunkCheckout } from '../../../tests/stackViewFixtures.ts';
import type { RepositoryIdentity } from '../../data/gitIdentity.ts';
import { placeOf, repositoryOf } from '../../data/gitIdentity.ts';
import type { Pull } from '../../data/pulls.ts';
import type { RepositoryStacks, TicketFacts } from '../../data/snapshot.ts';
import type { CheckoutState } from './gitFacts.ts';
import { sidebarViewKey } from './sidebarView.ts';
import type { SpaceLinks } from './spaceLinks.ts';

await setupKojaSpaces();

const { spaceMenuPopupHeight } = (await import('./spaceMenu.ts')) as {
  spaceMenuPopupHeight: (
    links: SpaceLinks,
    checkout: CheckoutState | undefined,
    zoom: number,
  ) => number;
};

beforeEach(() => {
  resetKojaSpaces();
});

afterAll(() => {
  restoreKojaSpaces();
});

const linkCheckouts = [{ ...trunkCheckout, branch: 'me-4-header' }, topCheckout];

const repository = repositoryOf(null, '/code/koja/.git');

const stackBranches = ['me-1-low', 'me-2-mid', 'me-3-top'];

// The top branch's own pull (999) is not the pull its stack records (505), so a fallback to the
// branch pull shows up as the wrong number. The recorded pull's head ref is a fork branch, so only
// the number the stack records reaches it.
const linkPulls = (): Pull[] => [
  pullFacts({ number: 503, headRefName: 'me-1-low', checks: { kind: 'read', value: 'failing' } }),
  pullFacts({ number: 504, headRefName: 'me-2-mid', state: 'MERGED' }),
  pullFacts({ number: 506, headRefName: 'me-4-header' }),
  readyPull({ number: 999, headRefName: 'me-3-top' }),
  readyPull({ number: 505, headRefName: 'me-3-top-fork' }),
];

const linkStack = (owner: RepositoryIdentity): Record<string, RepositoryStacks> =>
  stacksOf(owner, stackBranches, 'none', { 'me-1-low': 503, 'me-2-mid': 504, 'me-3-top': 505 });

const linkTicket = (id: string): TicketFacts => ({
  id,
  title: `The ${id} title`,
  state: 'In Progress',
  url: `https://linear.app/koja/issue/${id}`,
  parent: null,
});

// Two spaces with a ticket, a pull, and a branch each, so a space menu can be opened on a row and
// on a project header.
const useStackLinks = (): void => {
  const facts = storedFacts(linkCheckouts, {
    [repository.key]: { pulls: linkPulls(), failed: false },
  });

  facts.trackers = {
    [repository.key]: {
      workspace: 'koja',
      tickets: { 'ME-3': linkTicket('ME-3'), 'ME-4': linkTicket('ME-4') },
      failed: false,
    },
  };

  facts.stacks = linkStack(repository);

  showFacts(facts);

  state.spaceList = [space('m', true, '/code/koja'), space('w', false, '/code/koja-top')];
};

const context = { notify: () => undefined, stop_propagation: () => undefined };

const pressRow = (view: FakeView, id: string): void => {
  rightPress(rowOf(view, id), context);
};

const pressRowAt = (view: FakeView, id: string, pointerY: number): void => {
  rightPressAt(rowOf(view, id), { x: 100, y: pointerY }, context);
};

const rowLinks = {
  tab: 'space',
  target: { id: 'w' },
  ticket: { id: 'ME-3', url: 'https://linear.app/koja/issue/ME-3' },
  pull: { number: 505, url: 'https://github.com/example/example/pull/505' },
  branch: 'me-3-top',
};

const noLinks = { ticket: null, pull: null, branch: null };

const rowSpaceLinks = {
  ticket: { id: 'ME-3', url: 'https://linear.app/koja/issue/ME-3' },
  pull: { number: 505, url: 'https://github.com/example/example/pull/505' },
  branch: 'me-3-top',
};

const notesFolder = '/code/notes';

// A folder that is not a Git repository answers with no worktree rows, unlike an unread place.
const useNonGitSpace = (): void => {
  const facts = storedFacts([]);

  facts.git.places[placeOf(null, notesFolder).key] = { kind: 'none' };

  showFacts(facts);
  state.spaceList = [space('n', false, notesFolder)];
};

const openedHeight = (): number | undefined => {
  const [opened] = state.overlayCalls as { height: number }[];

  return opened?.height;
};

describe('koja-spaces space menu links', () => {
  test('right-clicking a stack space row opens the menu with its links', async () => {
    useStackLinks();

    const view = await loadView();

    pressRow(view, 'w');

    expect(state.overlayCalls).toEqual([
      expect.objectContaining({ mod: 'koja-menu', props: rowLinks }),
    ]);
  });

  test('right-clicking a project header opens the menu with its main space links', async () => {
    useStackLinks();

    const view = await loadView();

    pressRow(view, 'm');

    expect(state.overlayCalls).toEqual([
      expect.objectContaining({
        mod: 'koja-menu',
        props: {
          tab: 'space',
          target: { id: 'm' },
          ticket: { id: 'ME-4', url: 'https://linear.app/koja/issue/ME-4' },
          pull: { number: 506, url: 'https://github.com/example/example/pull/506' },
          branch: 'me-4-header',
        },
      }),
    ]);
  });

  test('a space menu opens at the sidebar edge, at the pointer height', async () => {
    useStackLinks();
    state.sidebarWidth = 268;

    const view = await loadView();

    pressRowAt(view, 'w', 120);

    expect(state.overlayCalls).toEqual([expect.objectContaining({ at: { x: 268, y: 120 } })]);
  });

  test('a project header menu opens at the same edge', async () => {
    useStackLinks();
    state.sidebarWidth = 300;

    const view = await loadView();

    pressRowAt(view, 'm', 48);

    expect(state.overlayCalls).toEqual([expect.objectContaining({ at: { x: 300, y: 48 } })]);
  });

  test('the menu edge follows the app zoom', async () => {
    useStackLinks();
    state.sidebarWidth = 268;
    state.zoom = 2;

    const view = await loadView();

    pressRowAt(view, 'w', 120);

    expect(state.overlayCalls).toEqual([expect.objectContaining({ at: { x: 536, y: 120 } })]);
  });

  test('an Inbox row opens the menu with the same links', async () => {
    useStackLinks();
    state.store.set(sidebarViewKey, 'inbox');

    const view = await loadView();

    pressRow(view, 'w');

    expect(state.overlayCalls).toEqual([
      expect.objectContaining({ mod: 'koja-menu', props: rowLinks }),
    ]);
  });
});

describe('koja-spaces space menu checkout height', () => {
  test('a project header menu is as tall as its known main checkout needs', async () => {
    useStackLinks();

    const view = await loadView();

    pressRow(view, 'm');

    const headerLinks = {
      ticket: { id: 'ME-4', url: 'https://linear.app/koja/issue/ME-4' },
      pull: { number: 506, url: 'https://github.com/example/example/pull/506' },
      branch: 'me-4-header',
    };

    expect(openedHeight()).toBe(spaceMenuPopupHeight(headerLinks, 'main', 1));
    expect(openedHeight()).not.toBe(spaceMenuPopupHeight(headerLinks, undefined, 1));
  });

  test('a row menu is as tall as its known non-Git checkout needs', async () => {
    useNonGitSpace();

    const view = await loadView();

    pressRow(view, 'n');

    expect(openedHeight()).toBe(spaceMenuPopupHeight(noLinks, null, 1));
    expect(openedHeight()).not.toBe(spaceMenuPopupHeight(noLinks, undefined, 1));
  });
});

describe('koja-spaces space menu zoom height', () => {
  test('a space menu popup is as tall as the app zoom needs', async () => {
    useStackLinks();
    state.zoom = 2;

    const view = await loadView();

    pressRow(view, 'w');

    expect(openedHeight()).toBe(spaceMenuPopupHeight(rowSpaceLinks, 'linked', 2));
    expect(openedHeight()).not.toBe(spaceMenuPopupHeight(rowSpaceLinks, 'linked', 1));
  });
});
