import type { Context, Element } from 'gpui-kit';
import type { SpaceInfo } from 'herdr';
import { openOverlay, settings } from 'herdr';

import { mainColumnInsets, numberOf, overlaySize } from '../../kit/index.ts';
import type { SpaceLinks } from './spaceLinks.ts';

export type SetCardClosed = (id: string, closed: boolean, cx: Context) => void;

// The menu sits beside the row it belongs to, at the sidebar's right edge, so it never covers the
// row's own facts. The popup's `at` is in window pixels, so the edge scales with the app's zoom.
const menuPoint = (pointerY: number): { x: number; y: number } => {
  const zoom = numberOf(settings()['zoom']) ?? 1;

  return { x: mainColumnInsets().left * zoom, y: pointerY };
};

const openSpaceMenu = (space: SpaceInfo, links: SpaceLinks, at: { x: number; y: number }): void => {
  // A popup is as tall as its items; the height is only the most.
  openOverlay({
    mod: 'koja-menu',
    kind: 'popup',
    at,
    width: overlaySize.menuWidth,
    height: overlaySize.menuHeight,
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
  setCardClosed: SetCardClosed | null,
): void => {
  element.on_mouse_down('right', (event, cx) => {
    setCardClosed?.(space.id, true, cx);
    openSpaceMenu(space, links, menuPoint(event.position.y));
  });
};
