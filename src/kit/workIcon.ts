import type { Element } from 'gpui-kit';
import { div } from 'gpui-kit';

import { icon, iconSlot } from './icon.ts';
import type { IconName } from './iconNames.ts';
import type { ThemeToken } from './palette.ts';
import { colors } from './theme.ts';
import { workNeedLabel } from './workNeed.ts';

export type WorkNeed = 'conflict' | 'failing' | 'review' | 'restack' | 'merge';

interface WorkLook {
  icon: IconName;
  color: ThemeToken;
}

export interface WorkIconOptions {
  // Draws the icon without its slot, for a row that brings its own.
  bare?: boolean;
  // The stack PR that raises the need, so the mark names the PR beside the need.
  pull?: number | null;
  // Says the need comes from another PR in the stack, not the row's own.
  stack?: boolean;
  // Draws the mark in muted ink, for facts a failed read left behind.
  muted?: boolean;
}

const workLooks: Record<WorkNeed, WorkLook> = {
  conflict: { icon: 'triangle-alert', color: 'blocked' },
  failing: { icon: 'circle-x', color: 'blocked' },
  review: { icon: 'message-square', color: 'ansi3' },
  restack: { icon: 'layers', color: 'ansi3' },
  merge: { icon: 'git-merge', color: 'done' },
};

export const emptyWorkSlot = (): Element => iconSlot(div());

export const isWorkNeed = (value: string): value is WorkNeed => Object.hasOwn(workLooks, value);

export const workNeedColor = (need: WorkNeed): ThemeToken => workLooks[need].color;

// The words for a need, with the PR that raises it when one is known.
export const workNeedText = (
  need: WorkNeed,
  pull: number | null,
  options: { stack?: boolean; lastKnown?: boolean } = {},
): string => {
  const label = workNeedLabel(need);

  if (pull === null) {
    return label;
  }

  const prefix = options.stack === true ? 'Stack: ' : '';
  const known = options.lastKnown === true ? 'Last known: ' : '';

  return `${prefix}${known}#${pull} · ${label}`;
};

export const workIcon = (need: WorkNeed, options: WorkIconOptions = {}): Element => {
  const look = workLooks[need];
  const label = workNeedText(need, options.pull ?? null, options);
  const color = options.muted === true ? 'muted' : look.color;

  const glyph = icon(look.icon, 'small').text_color(colors()[color]);
  const mark = options.bare === true ? div().flex_none().child(glyph) : iconSlot(glyph);

  return mark.tooltip(label).accessibility_label(label);
};
