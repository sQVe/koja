import { h_flex, v_flex } from 'gpui-base';
import type { Element } from 'gpui-kit';
import { div } from 'gpui-kit';

import { rowHeight, sidebarSize, spacing } from './size.ts';
import { stackProgress } from './stackProgress.ts';
import { separator } from './text.ts';
import { roleText, withTextRole } from './textRole.ts';
import type { WorkNeed } from './workIcon.ts';
import { workNeedText } from './workIcon.ts';

export interface SpaceFooterNeed {
  work: WorkNeed;
  pull: number | null;
  // Draws the line in muted ink, for facts a failed read left behind.
  muted?: boolean;
}

export interface SpaceFooterOptions {
  title: string;
  progress?: { merged: number; total: number; muted?: boolean };
  pull?: { link: Element; status: string; muted?: boolean };
  stack?: SpaceFooterNeed;
  place?: SpaceFooterPlace;
  links: Element[];
}

export interface SpaceFooterPlace {
  project: string;
  // Drawn after the project unless the title already names the space.
  space?: string;
}

const titleLineHeight = rowHeight.small;

const footerLine = (start: Element, end: Element[] = []): Element =>
  h_flex()
    .flex_none()
    .min_w(0)
    .h(rowHeight.small)
    .px(sidebarSize.rowContentInset)
    .gap(spacing.small)
    .items_center()
    .child(start)
    .children(end);

const joinedItems = (items: Element[]): Element => {
  const joined = h_flex().flex_1().min_w(0).gap(spacing.xsmall).items_center();

  items.forEach((item, index) => {
    if (index > 0) {
      const dotBox = div().flex_none();
      const dot = withTextRole(dotBox, 'detail').child('·');

      joined.child(dot);
    }

    joined.child(item);
  });

  return joined;
};

const pullOf = (options: SpaceFooterOptions): Element[] => {
  if (options.pull === undefined) {
    return [];
  }

  const color = options.pull.muted === true ? 'muted' : undefined;
  const status = roleText('detail', `· ${options.pull.status}`, color);

  return [footerLine(options.pull.link, [status])];
};

const stackOf = (options: SpaceFooterOptions): Element[] => {
  if (options.stack === undefined) {
    return [];
  }

  const text = workNeedText(options.stack.work, options.stack.pull, {
    stack: true,
    lastKnown: options.stack.muted === true,
  });

  const color = options.stack.muted === true ? 'muted' : undefined;

  return [footerLine(roleText('detail', text, color))];
};

const placeTextOf = (place: SpaceFooterPlace, title: string): string => {
  if (place.space === undefined || place.space === title) {
    return place.project;
  }

  return `${place.project} / ${place.space}`;
};

const placeOf = (options: SpaceFooterOptions): Element[] => {
  if (options.place === undefined) {
    return [];
  }

  const text = placeTextOf(options.place, options.title);

  return [roleText('detail', text).flex_1().tooltip(text)];
};

const placeLineOf = (options: SpaceFooterOptions): Element[] => {
  const items = [...placeOf(options), ...options.links];

  if (items.length === 0) {
    return [];
  }

  return [footerLine(joinedItems(items))];
};

// The title wraps to two lines and then cuts; the progress sits at the end of the first line.
const titleTextOf = (title: string): Element => {
  const box = div()
    .flex_1()
    .min_w(0)
    .whitespace_normal()
    .line_height(`${titleLineHeight}px`)
    .max_h(titleLineHeight * 2)
    .overflow_hidden()
    .tooltip(title);

  return withTextRole(box, 'title').child(title);
};

const progressOf = (options: SpaceFooterOptions): Element[] => {
  if (options.progress === undefined) {
    return [];
  }

  const progress = stackProgress({ ...options.progress, label: 'merged' });

  return [h_flex().flex_none().h(titleLineHeight).items_center().child(progress)];
};

export const spaceFooter = (options: SpaceFooterOptions): Element => {
  const separatorRow = div().mx(spacing.xsmall).child(separator());

  const titleLine = h_flex()
    .flex_none()
    .min_w(0)
    .px(sidebarSize.rowContentInset)
    .gap(spacing.small)
    .items_start()
    .child(titleTextOf(options.title))
    .children(progressOf(options));

  const footer = v_flex()
    .flex_none()
    .min_w(0)
    .child(separatorRow)
    .child(titleLine)
    .children(pullOf(options))
    .children(stackOf(options))
    .children(placeLineOf(options));

  return footer;
};
