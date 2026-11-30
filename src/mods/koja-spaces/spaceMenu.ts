import type { Context, Element } from 'gpui-kit';
import type { SpaceInfo } from 'herdr';
import { openOverlay, settings } from 'herdr';

import { mainColumnInsets, numberOf, overlayPopupHeight, overlaySize } from '../../kit/index.ts';
import { watchActions } from '../../kit/space/watches.ts';
import type { SpaceLinks } from './spaceLinks.ts';

export type SetCardClosed = (id: string, closed: boolean, cx: Context) => void;

// The menu props a space's links decide, so one selection feeds both the rows and the popup cap.
export interface LinkProps {
  ticket?: NonNullable<SpaceLinks['ticket']>;
  pull?: NonNullable<SpaceLinks['pull']>;
  branch?: NonNullable<SpaceLinks['branch']>;
}

// The menu sits beside the row it belongs to, at the sidebar's right edge, so it never covers the
// row's own facts. The popup's `at` is in window pixels, so the edge scales with the app's zoom.
const menuPoint = (pointerY: number, zoom: number): { x: number; y: number } => ({
  x: mainColumnInsets().left * zoom,
  y: pointerY,
});

const appZoom = (): number => numberOf(settings()['zoom']) ?? 1;

export const linkProps = (links: SpaceLinks): LinkProps => ({
  ...(links.ticket === null ? {} : { ticket: links.ticket }),
  ...(links.pull === null ? {} : { pull: links.pull }),
  ...(links.branch === null ? {} : { branch: links.branch }),
});

const linkRows = (props: LinkProps): number => {
  const ticketRows = props.ticket === undefined ? 0 : 1;
  const pullRows = props.pull === undefined ? 0 : 1 + watchActions.length;
  const branchRows = props.branch === undefined ? 0 : 1;

  return ticketRows + pullRows + branchRows;
};

// The most worktree rows a checkout can draw: New worktree, Open worktree, and Remove worktree for
// a linked worktree. The menu reads the folder again, so the snapshot cannot promise fewer.
const worktreeRows = 3;

// Rename above the links and Close space below them.
const fixedRows = 2;

// A popup sizes to its content, so this height is only a cap and must never be below the rows the
// menu draws.
export const spaceMenuPopupHeight = (props: LinkProps, zoom: number): number => {
  const linkCount = linkRows(props);
  const rows = fixedRows + linkCount + worktreeRows;
  const groups = 1 + (linkCount === 0 ? 0 : 1);

  return overlayPopupHeight(rows, groups, zoom);
};

const openSpaceMenu = (space: SpaceInfo, links: SpaceLinks, pointerY: number): void => {
  const zoom = appZoom();
  const props = linkProps(links);

  openOverlay({
    mod: 'koja-menu',
    kind: 'popup',
    at: menuPoint(pointerY, zoom),
    width: overlaySize.menuWidth,
    height: spaceMenuPopupHeight(props, zoom),
    props: {
      tab: 'space',
      target: { id: space.id },
      ...props,
    },
  });
};

export const bindSpaceMenu = (
  element: Element,
  space: SpaceInfo,
  links: SpaceLinks,
  setCardClosed: SetCardClosed | null,
): void => {
  element.on_mouse_down('right', (event, cx) => {
    setCardClosed?.(space.id, true, cx);
    openSpaceMenu(space, links, event.position.y);
  });
};
