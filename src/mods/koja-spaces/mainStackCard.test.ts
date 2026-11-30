import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import {
  drawnTexts,
  elementsWithId,
  elementsWithStyle,
  elementWithText,
  hoverOut,
  rightPress,
} from '../../../tests/drawn.ts';
import type { DrawnElement } from '../../../tests/drawn.ts';
import type { FakeView } from '../../../tests/kojaSpacesView.ts';
import {
  anotherOwner,
  loadView,
  resetKojaSpaces,
  restoreKojaSpaces,
  setupKojaSpaces,
  space,
  state,
} from '../../../tests/kojaSpacesView.ts';
import { rowOf, useStackSpaces } from '../../../tests/stackViewFixtures.ts';
import { overlaySize } from '../../kit/size.ts';
import { sidebarViewKey } from './sidebarView.ts';
import type { SpaceLinks } from './spaceLinks.ts';
import type { LinkProps } from './spaceMenu.ts';

await setupKojaSpaces();

const { linkProps, spaceMenuPopupHeight } = (await import('./spaceMenu.ts')) as {
  linkProps: (links: SpaceLinks) => LinkProps;
  spaceMenuPopupHeight: (props: LinkProps, zoom: number) => number;
};

beforeEach(() => {
  resetKojaSpaces();
});

afterAll(() => {
  restoreKojaSpaces();
});

const context = { notify: () => undefined, stop_propagation: () => undefined };

const cardOf = (view: FakeView, id: string): DrawnElement | null => {
  const wrappers = elementsWithStyle(view.render(), 'content');

  const wrapper = wrappers.find((element) => elementsWithId(element, `space-${id}`).length > 0);
  const card = wrapper?.styles['content']?.[0];

  return card === undefined ? null : (card as DrawnElement);
};

describe('koja-spaces stack card', () => {
  test("a stack space's row opens a card listing its pulls", async () => {
    anotherOwner();
    useStackSpaces(true);

    const view = await loadView();
    const card = cardOf(view, 'w');

    if (card === null) {
      throw new Error('The stack row draws no card.');
    }

    const texts = drawnTexts(card);

    expect(texts).toContain('#503');
    expect(texts).toContain('#504');
    expect(texts).toContain('Fixture PR 504');
    expect(texts).toContain('#505');
  });

  test('a long stack row title stays readable in its card header', async () => {
    anotherOwner();
    useStackSpaces(true);
    const longName = 'A long named space title that the row cuts to fit its line';

    state.spaceList = [
      space('m', true, '/code/koja'),
      { ...space('w', false, '/code/koja-top'), name: longName },
    ];

    const view = await loadView();
    const card = cardOf(view, 'w');

    if (card === null) {
      throw new Error('The stack row draws no card.');
    }

    expect(elementWithText(card, longName)?.tooltipText).toBe(longName);
  });

  test("a stack space's row wraps its card with the space's id and a left anchor", async () => {
    anotherOwner();
    useStackSpaces(true);

    const view = await loadView();

    const wrapper = elementsWithStyle(view.render(), 'content').find(
      (element) => elementsWithId(element, 'space-w').length > 0,
    );

    expect(wrapper?.styles['hoverCardId']?.[0]).toBe('stack-card-w');
    expect(wrapper?.styles['anchor']?.[0]).toBe('left_center');
  });

  test('a space without a stack gets no card', async () => {
    anotherOwner();
    useStackSpaces(false);

    const view = await loadView();

    expect(cardOf(view, 'w')).toBeNull();
  });

  test('an Inbox row with a stack opens a card listing its pulls', async () => {
    anotherOwner();
    useStackSpaces(true);
    state.store.set(sidebarViewKey, 'inbox');

    const view = await loadView();
    const card = cardOf(view, 'w');

    if (card === null) {
      throw new Error('The stack row draws no card.');
    }

    const texts = drawnTexts(card);

    expect(texts).toContain('#503');
    expect(texts).toContain('#504');
    expect(texts).toContain('Fixture PR 504');
    expect(texts).toContain('#505');
  });
});

describe('koja-spaces stack card close', () => {
  test('a right press on a row draws it without its stack card', async () => {
    anotherOwner();
    useStackSpaces(true);

    const view = await loadView();

    rightPress(rowOf(view, 'w'), context);

    expect(cardOf(view, 'w')).toBeNull();
  });

  test('the card returns after the pointer leaves the row', async () => {
    anotherOwner();
    useStackSpaces(true);

    const view = await loadView();

    rightPress(rowOf(view, 'w'), context);

    expect(cardOf(view, 'w')).toBeNull();

    hoverOut(rowOf(view, 'w'), context);

    expect(cardOf(view, 'w')).not.toBeNull();
  });

  test('a right press and an exit on the same rendered row reopen its card', async () => {
    anotherOwner();
    useStackSpaces(true);

    const view = await loadView();
    const row = rowOf(view, 'w');

    rightPress(row, context);

    expect(cardOf(view, 'w')).toBeNull();

    hoverOut(row, context);

    expect(cardOf(view, 'w')).not.toBeNull();
  });

  test('leaving another row keeps the closed card closed', async () => {
    anotherOwner();
    useStackSpaces(true);

    state.spaceList = [
      space('m', true, '/code/koja'),
      space('w', false, '/code/koja-top'),
      space('v', false, '/code/koja-top'),
    ];

    const view = await loadView();

    rightPress(rowOf(view, 'w'), context);

    expect(cardOf(view, 'w')).toBeNull();

    hoverOut(rowOf(view, 'v'), context);

    expect(cardOf(view, 'w')).toBeNull();
  });

  test("a right press on one row keeps the other rows' cards", async () => {
    anotherOwner();
    useStackSpaces(true);

    state.spaceList = [
      space('m', true, '/code/koja'),
      space('w', false, '/code/koja-top'),
      space('v', false, '/code/koja-top'),
    ];

    const view = await loadView();

    rightPress(rowOf(view, 'v'), context);

    expect(cardOf(view, 'v')).toBeNull();
    expect(cardOf(view, 'w')).not.toBeNull();
  });
});

describe('koja-spaces row interaction', () => {
  test('a right click on a row opens its space menu', async () => {
    useStackSpaces(true);
    state.store.set(sidebarViewKey, 'inbox');

    const view = await loadView();

    rightPress(rowOf(view, 'w'), context);

    const links = {
      ticket: null,
      pull: { number: 505, url: 'https://github.com/example/example/pull/505' },
      branch: 'me-3-top',
    };

    expect(state.overlayCalls).toEqual([
      expect.objectContaining({
        mod: 'koja-menu',
        kind: 'popup',
        width: overlaySize.menuWidth,
        height: spaceMenuPopupHeight(linkProps(links), 1),
        props: {
          tab: 'space',
          target: { id: 'w' },
          pull: { number: 505, url: 'https://github.com/example/example/pull/505' },
          branch: 'me-3-top',
        },
      }),
    ]);
  });
});
