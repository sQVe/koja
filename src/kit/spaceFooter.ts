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
  progress?: { merged: number; total: number };
  pull?: { link: Element; status: string; muted?: boolean };
  stack?: SpaceFooterNeed;
  links: Element[];
}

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

const joinedLinks = (links: Element[]): Element => {
  const joined = h_flex().flex_1().min_w(0).gap(spacing.xsmall).items_center();

  links.forEach((link, index) => {
    if (index > 0) {
      const dotBox = div().flex_none();
      const dot = withTextRole(dotBox, 'detail').child('·');

      joined.child(dot);
    }

    joined.child(link);
  });

  return joined;
};

const progressOf = (options: SpaceFooterOptions): Element[] => {
  if (options.progress === undefined) {
    return [];
  }

  return [stackProgress({ ...options.progress, label: 'merged' })];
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

  const text = workNeedText(options.stack.work, options.stack.pull, { stack: true });
  const color = options.stack.muted === true ? 'muted' : undefined;

  return [footerLine(roleText('detail', text, color))];
};

export const spaceFooter = (options: SpaceFooterOptions): Element => {
  const separatorRow = div().mx(spacing.xsmall).child(separator());
  const title = roleText('title', options.title).flex_1().tooltip(options.title);
  const titleLine = footerLine(title, progressOf(options));

  const footer = v_flex()
    .flex_none()
    .min_w(0)
    .child(separatorRow)
    .child(titleLine)
    .children(pullOf(options))
    .children(stackOf(options));

  if (options.links.length === 0) {
    return footer;
  }

  return footer.child(footerLine(joinedLinks(options.links)));
};
