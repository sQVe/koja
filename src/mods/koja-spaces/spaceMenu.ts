import type { Context, Element } from 'gpui-kit';
import type { SpaceInfo } from 'herdr';
import { openOverlay, settings } from 'herdr';

import { mainColumnInsets, numberOf, overlayPopupHeight, overlaySize } from '../../kit/index.ts';
import { watchActions } from '../../kit/space/watches.ts';
import type { CheckoutState } from './gitFacts.ts';
import type { SpaceLinks } from './spaceLinks.ts';

export type SetCardClosed = (id: string, closed: boolean, cx: Context) => void;

// The menu sits beside the row it belongs to, at the sidebar's right edge, so it never covers the
// row's own facts. The popup's `at` is in window pixels, so the edge scales with the app's zoom.
const menuPoint = (pointerY: number, zoom: number): { x: number; y: number } => ({
  x: mainColumnInsets().left * zoom,
  y: pointerY,
});

const appZoom = (): number => numberOf(settings()['zoom']) ?? 1;

const linkRows = (links: SpaceLinks): number => {
  const ticketRows = links.ticket === null ? 0 : 1;
  const pullRows = links.pull === null ? 0 : 1 + watchActions.length;
  const branchRows = links.branch === null ? 0 : 1;

  return ticketRows + pullRows + branchRows;
};

// A linked worktree draws New worktree, Open worktree, and Remove worktree; a failed read draws one
// error line in place of them.
const worktreeRowCounts = { main: 2, linked: 3, failed: 1, none: 0 } as const;

// An unread place may turn out to be any of them, so it takes the most.
const worktreeRows = (checkout: CheckoutState | undefined): number => {
  if (checkout === undefined) {
    return worktreeRowCounts.linked;
  }

  return checkout === null ? worktreeRowCounts.none : worktreeRowCounts[checkout];
};

// A popup sizes to its content, so this height is only a cap and must never be below the rows the
// menu draws.
export const spaceMenuPopupHeight = (
  links: SpaceLinks,
  checkout: CheckoutState | undefined,
  zoom: number,
): number => {
  const linkCount = linkRows(links);
  const rows = 1 + linkCount + worktreeRows(checkout) + 1;
  const groups = 1 + (linkCount === 0 ? 0 : 1);

  return overlayPopupHeight(rows, groups, zoom);
};

const openSpaceMenu = (
  space: SpaceInfo,
  links: SpaceLinks,
  checkout: CheckoutState | undefined,
  pointerY: number,
): void => {
  const zoom = appZoom();

  openOverlay({
    mod: 'koja-menu',
    kind: 'popup',
    at: menuPoint(pointerY, zoom),
    width: overlaySize.menuWidth,
    height: spaceMenuPopupHeight(links, checkout, zoom),
    props: {
      tab: 'space',
      target: { id: space.id },
      ...(links.ticket === null ? {} : { ticket: links.ticket }),
      ...(links.pull === null ? {} : { pull: links.pull }),
      ...(links.branch === null ? {} : { branch: links.branch }),
    },
  });
};

export const bindSpaceMenu = (
  element: Element,
  space: SpaceInfo,
  links: SpaceLinks,
  checkout: CheckoutState | undefined,
  setCardClosed: SetCardClosed | null,
): void => {
  element.on_mouse_down('right', (event, cx) => {
    setCardClosed?.(space.id, true, cx);
    openSpaceMenu(space, links, checkout, event.position.y);
  });
};
