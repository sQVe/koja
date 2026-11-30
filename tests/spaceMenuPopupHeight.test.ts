import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { placeOf } from '../src/data/gitIdentity.ts';
import { overlayCardSize, popupFrameBorder, rowHeight, separatorHeight } from '../src/kit/size.ts';
import type {
  Checkout,
  MenuAction,
  MenuEntry,
  MenuHost,
  MenuProps,
} from '../src/mods/koja-menu/entries.ts';
import type { SpaceLinks } from '../src/mods/koja-spaces/spaceLinks.ts';
import type { LinkProps } from '../src/mods/koja-spaces/spaceMenu.ts';
import { rightPress } from './drawn.ts';
import {
  loadSpaceMenu,
  loadView,
  resetKojaSpaces,
  restoreKojaSpaces,
  setupKojaSpaces,
  showFacts,
  space,
  state,
  storedFacts,
} from './kojaSpacesView.ts';
import { rowOf, useStackSpaces } from './stackViewFixtures.ts';

await setupKojaSpaces();

const entries = (await import('../src/mods/koja-menu/entries.ts')) as {
  isAction: (entry: MenuEntry) => entry is MenuAction;
  menuEntries: (menu: MenuProps, checkout: Checkout, host: MenuHost) => MenuEntry[];
  readMenuProps: (value: unknown) => MenuProps;
};

const { linkProps, spaceMenuPopupHeight } = await loadSpaceMenu();

beforeEach(() => {
  resetKojaSpaces();
});

afterAll(() => {
  restoreKojaSpaces();
});

const context = { notify: () => undefined, stop_propagation: () => undefined };

const host: MenuHost = {
  run: () => undefined,
  openWorktreeDialog: () => undefined,
  openGroveDialog: () => undefined,
  setWatch: () => undefined,
  terminals: () => [],
  panes: () => [],
  themes: () => [],
};

// The height of the mod's view inside a popup, after Herdr draws its frame on each edge at one
// device pixel that the app zoom does not scale.
const viewHeightOf = (popupHeight: number, zoom: number): number =>
  popupHeight - (2 * popupFrameBorder) / zoom;

const cardInset = overlayCardSize.padding + overlayCardSize.border;

const linksOf = (options: { ticket: boolean; pull: boolean; branch: boolean }): SpaceLinks => ({
  ticket: options.ticket ? { id: 'ME-1', url: 'https://linear.app/koja/issue/ME-1' } : null,
  pull: options.pull ? { number: 5, url: 'https://example.invalid/koja/pull/5' } : null,
  branch: options.branch ? 'me-1-branch' : null,
});

const propsOf = (props: LinkProps): MenuProps => ({
  kind: 'space',
  target: { pane: null, terminal: null, id: 'space-1', space: null },
  ...props,
});

const rowBottoms = (items: readonly MenuEntry[]): number[] => {
  const bottoms: number[] = [];
  let top = cardInset;

  items.forEach((item, index) => {
    if (index > 0) {
      top += overlayCardSize.gap;
    }

    if (entries.isAction(item) && item.group) {
      top += separatorHeight;
    }

    top += rowHeight.small;
    bottoms.push(top);
  });

  return bottoms;
};

const lowestBottom = (props: LinkProps, checkout: Checkout): number => {
  const items = entries.menuEntries(propsOf(props), checkout, host);

  return Math.max(...rowBottoms(items));
};

describe('koja-spaces space menu popup height', () => {
  test('every entry the space menu builds is reachable at the popup height', async () => {
    const zooms = [0.5, 1, 2] as const;

    for (const zoom of zooms) {
      resetKojaSpaces();
      state.zoom = zoom;
      useStackSpaces(true);

      const view = await loadView();

      rightPress(rowOf(view, 'w'), context);

      const [opened] = state.overlayCalls as { props: unknown; height: number }[];

      if (opened === undefined) {
        throw new Error('The right click opened no space menu.');
      }

      const items = entries.menuEntries(entries.readMenuProps(opened.props), 'linked', host);
      const labels = items.map((item) => (entries.isAction(item) ? item.label : item.text));
      const lowest = Math.max(...rowBottoms(items));

      expect(labels.at(-1)).toBe('Close space');
      expect(lowest).toBeLessThanOrEqual(viewHeightOf(opened.height, zoom) - cardInset);
    }
  });

  test('a cap opened from a non-Git snapshot still holds a linked menu', async () => {
    const folder = '/code/notes';
    const facts = storedFacts([]);

    facts.git.places[placeOf(null, folder).key] = { kind: 'none' };

    showFacts(facts);
    state.spaceList = [space('n', false, folder)];

    const view = await loadView();

    rightPress(rowOf(view, 'n'), context);

    const [opened] = state.overlayCalls as { props: unknown; height: number }[];

    if (opened === undefined) {
      throw new Error('The right click opened no space menu.');
    }

    const items = entries.menuEntries(entries.readMenuProps(opened.props), 'linked', host);
    const labels = items.map((item) => (entries.isAction(item) ? item.label : item.text));
    const lowest = Math.max(...rowBottoms(items));

    expect(labels.at(-1)).toBe('Close space');
    expect(lowest).toBeLessThanOrEqual(viewHeightOf(opened.height, 1) - cardInset);
  });

  test('one cap covers every checkout the menu can draw', () => {
    const checkouts = [null, 'main', 'linked', 'failed'] as const;
    const zooms = [0.5, 1, 2] as const;
    const clipped: unknown[] = [];

    for (const ticket of [false, true]) {
      for (const pull of [false, true]) {
        for (const branch of [false, true]) {
          const props = linkProps(linksOf({ ticket, pull, branch }));

          for (const zoom of zooms) {
            const height = spaceMenuPopupHeight(props, zoom);
            const viewHeight = viewHeightOf(height, zoom);

            for (const checkout of checkouts) {
              const bottom = lowestBottom(props, checkout);

              if (bottom > viewHeight - cardInset) {
                clipped.push({ ticket, pull, branch, checkout, zoom, height, bottom });
              }
            }
          }
        }
      }
    }

    expect(clipped).toEqual([]);
  });
});
