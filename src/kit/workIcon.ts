import type { Element } from 'gpui-kit';
import { div } from 'gpui-kit';

import { icon, iconSlot } from './icon.ts';
import type { IconName } from './iconNames.ts';
import type { ThemeToken } from './palette.ts';
import { colors } from './theme.ts';

export type WorkNeed = 'conflict' | 'failing' | 'review' | 'restack' | 'merge';

interface WorkLook {
  icon: IconName;
  color: ThemeToken;
  label: string;
}

export interface WorkIconOptions {
  // Draws the icon without its slot, for a row that brings its own.
  bare?: boolean;
  // The stack PR that raises the need, so the mark names the PR beside the need.
  pull?: number | null;
  // Draws the mark in muted ink, for facts a failed read left behind.
  muted?: boolean;
}

const workLooks: Record<WorkNeed, WorkLook> = {
  conflict: { icon: 'triangle-alert', color: 'blocked', label: 'Conflict' },
  failing: { icon: 'circle-x', color: 'blocked', label: 'CI failing' },
  review: { icon: 'message-square', color: 'ansi3', label: 'Review feedback' },
  restack: { icon: 'layers', color: 'ansi3', label: 'Restack needed' },
  merge: { icon: 'git-merge', color: 'done', label: 'Ready to merge' },
};

export const emptyWorkSlot = (): Element => iconSlot(div());

export const isWorkNeed = (value: string): value is WorkNeed => Object.hasOwn(workLooks, value);

export const workNeedColor = (need: WorkNeed): ThemeToken => workLooks[need].color;

const workNeedLabel = (need: WorkNeed): string => workLooks[need].label;

// The words for a need, with the PR that raises it when one is known.
export const workNeedText = (need: WorkNeed, pull: number | null): string => {
  const label = workNeedLabel(need);

  return pull === null ? label : `#${pull} · ${label}`;
};

export const workIcon = (need: WorkNeed, options: WorkIconOptions = {}): Element => {
  const look = workLooks[need];
  const label = workNeedText(need, options.pull ?? null);
  const color = options.muted === true ? 'muted' : look.color;

  const glyph = icon(look.icon, 'small').text_color(colors()[color]);
  const mark = options.bare === true ? div().flex_none().child(glyph) : iconSlot(glyph);

  return mark.tooltip(label).accessibility_label(label);
};
