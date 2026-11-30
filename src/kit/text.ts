import { h_flex } from 'gpui-base';
import type { Element } from 'gpui-kit';
import { div } from 'gpui-kit';

import { highlightRuns } from './highlight.ts';
import { formatKeys } from './keys.ts';
import type { Color, ThemeToken } from './palette.ts';
import { detailYield, spacing, textSize } from './size.ts';
import { withTextRole } from './textRole.ts';
import { colors } from './theme.ts';
import { currentPlatform } from './window.ts';

export const separator = (): Element =>
  div().flex_none().my(spacing.xsmall).h(spacing.hairline).bg(colors().border);

export const detailText = (text: string, color = colors().dim): Element =>
  div().flex_none().text_size(textSize.small).text_color(color).child(text);

// A detail line that gives up its width to its neighbours, for a row whose facts must fit.
export const yieldingDetailText = (
  text: string,
  color = colors().dim,
  minWidth: number = spacing.none,
): Element =>
  div()
    .min_w(minWidth)
    .flex_shrink(detailYield)
    .truncate()
    .text_size(textSize.small)
    .text_color(color)
    .child(text);

export const bodyText = (text: string, color = colors().muted): Element =>
  div()
    .flex_none()
    .min_w(0)
    .whitespace_normal()
    .text_size(textSize.default)
    .text_color(color)
    .child(text);

// A link that must fit a narrow space cuts in the middle so both ends stay visible.
export const linkText = (
  text: string,
  cut?: 'middle',
  color: ThemeToken = 'foreground',
): Element => {
  const cuts = cut === 'middle';
  const box = cuts ? div().min_w(0) : div().flex_none();
  const link = withTextRole(box, 'detail', color).underline().cursor_pointer().child(text);

  if (!cuts) {
    return link;
  }

  return link.truncate().text_ellipsis_middle().flex_shrink(1);
};

const unbroken = (text: string): string => text.replaceAll(' ', '\u00a0');

const hiddenText = (text: string): Element => div().flex_none().invisible().child(unbroken(text));

// Draws text.slice(start, end) by drawing text.slice(0, end) as one string and clipping off its
// first `start` letters, so each letter keeps the position and kerning it has in the whole text.
const clippedRun = (text: string, start: number, end: number, color: Color): Element => {
  const shownText = div()
    .flex_none()
    .text_color(color)
    .child(unbroken(text.slice(0, end)));

  const shown = h_flex().flex_1().min_w(0).overflow_hidden().justify_end().child(shownText);
  const hiddenStart = hiddenText(text.slice(0, start));
  const window = h_flex().absolute().inset_0().child(hiddenStart).child(shown);
  const hiddenEnd = hiddenText(text.slice(0, end));

  return div().absolute().top_0().left_0().child(hiddenEnd).child(window);
};

// Text with the letters a search matched in the accent color. Herdr cannot color part of one text
// element, and separate elements per run lose kerning at each run edge, so every run is a clipped
// layer of the whole text. The text clips instead of ending in an ellipsis.
export const highlightedText = (
  text: string,
  positions: readonly number[],
  emphasized: boolean,
): Element => {
  const palette = colors();
  const plain = emphasized ? palette.foreground : palette.muted;

  let start = 0;

  const layers = highlightRuns(text, positions).map((run) => {
    const end = start + run.text.length;
    const color = run.highlighted ? palette.accent : plain;
    const layer = clippedRun(text, start, end, color);

    start = end;

    return layer;
  });

  return div().relative().min_w(0).overflow_hidden().child(hiddenText(text)).children(layers);
};

export const keyHint = (keysText: string): Element => {
  const box = div().flex_none();

  return withTextRole(box, 'detail').child(formatKeys(keysText, currentPlatform()));
};
