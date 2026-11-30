import { overlayCardSize, popupFrameBorder, rowHeight, separatorHeight, spacing } from '../size.ts';

// The outer popup height a card of rows and groups needs at an app zoom: a line for each row, a
// separator above each group's first row, the card's gap between its children, the card's padding
// and border, and Herdr's frame on each edge. Herdr scales the requested height by the zoom but
// draws its frame at one device pixel, so the frame takes 1 / zoom of the opener's units.
export const overlayPopupHeight = (rows: number, groups: number, zoom: number): number => {
  const lines = rows * rowHeight.small;
  const separators = groups * separatorHeight;
  const gaps = Math.max(rows - 1, 0) * spacing.xxsmall;
  const inset = overlayCardSize.padding + overlayCardSize.border;
  const frame = 2 * (inset + popupFrameBorder / zoom);

  return lines + separators + gaps + frame;
};
