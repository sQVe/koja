import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import {
  overlayCardSize,
  popupFrameBorder,
  rowHeight,
  separatorHeight,
  spacing,
} from '../src/kit/size.ts';
import type { MenuAction, MenuEntry, MenuHost, MenuProps } from '../src/mods/koja-menu/entries.ts';
import type { CheckoutState } from '../src/mods/koja-spaces/gitFacts.ts';
import type { SpaceLinks } from '../src/mods/koja-spaces/spaceLinks.ts';
import { rightPress } from './drawn.ts';
import {
  loadView,
  resetKojaSpaces,
  restoreKojaSpaces,
  setupKojaSpaces,
  state,
} from './kojaSpacesView.ts';
import { rowOf, useStackSpaces } from './stackViewFixtures.ts';

await setupKojaSpaces();

const entries = (await import('../src/mods/koja-menu/entries.ts')) as {
  isAction: (entry: MenuEntry) => entry is MenuAction;
  menuEntries: (menu: MenuProps, checkout: CheckoutState, host: MenuHost) => MenuEntry[];
  readMenuProps: (value: unknown) => MenuProps;
};

const { spaceMenuPopupHeight } = (await import('../src/mods/koja-spaces/spaceMenu.ts')) as {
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

const propsOf = (links: SpaceLinks): MenuProps => ({
  kind: 'space',
  target: { pane: null, terminal: null, id: 'space-1', space: null },
  ...(links.ticket === null ? {} : { ticket: links.ticket }),
  ...(links.pull === null ? {} : { pull: links.pull }),
  ...(links.branch === null ? {} : { branch: links.branch }),
});

// Where each row ends inside the card, as the card stacks it: its own padding and border, the gap
// between children, the separator above a group's first row, and a line for each row.
const rowBottoms = (items: readonly MenuEntry[]): number[] => {
  const bottoms: number[] = [];
  let top = cardInset;

  items.forEach((item, index) => {
    if (index > 0) {
      top += spacing.xxsmall;
    }

    if (entries.isAction(item) && item.group) {
      top += separatorHeight;
    }

    top += rowHeight.small;
    bottoms.push(top);
  });

  return bottoms;
};

const lowestBottom = (links: SpaceLinks, checkout: CheckoutState): number => {
  const items = entries.menuEntries(propsOf(links), checkout, host);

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

  test('the popup cap is never below the entries it holds', () => {
    const checkouts = [null, 'main', 'linked', 'failed'] as const;
    const zooms = [0.5, 1, 2] as const;
    const clipped: unknown[] = [];

    for (const ticket of [false, true]) {
      for (const pull of [false, true]) {
        for (const branch of [false, true]) {
          const links = linksOf({ ticket, pull, branch });

          for (const checkout of checkouts) {
            for (const zoom of zooms) {
              const height = spaceMenuPopupHeight(links, checkout, zoom);
              const viewHeight = viewHeightOf(height, zoom);
              const bottom = lowestBottom(links, checkout);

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

  test('an unread checkout reserves the most worktree rows', () => {
    const links = { ticket: null, pull: null, branch: null };

    expect(spaceMenuPopupHeight(links, undefined, 1)).toBe(
      spaceMenuPopupHeight(links, 'linked', 1),
    );
  });
});
