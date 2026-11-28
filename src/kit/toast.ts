import { h_flex, v_flex } from 'gpui-base';
import type { Element } from 'gpui-kit';
import { div } from 'gpui-kit';

import { withHover } from './hover.ts';
import { iconSlot, pathIcon } from './icon.ts';
import type { ThemeToken } from './palette.ts';
import { popupSurface } from './popupSurface.ts';
import { spacing, toastSize } from './size.ts';
import { indicator } from './statusMark.ts';
import type { TextRole } from './textRole.ts';
import { roleText, withTextRole } from './textRole.ts';
import { colors } from './theme.ts';
import type { ToastLevel } from './toast/toastLevel.ts';

export interface ToastIcon {
  path: string;
  tint: boolean;
}

export interface ToastCardOptions {
  id: string;
  level: ToastLevel;
  icon: ToastIcon | null;
  title: string;
  body: Element | string | null;
  // A fill card fills the overlay: a string body is shortened to one line and an Element body is drawn as given. A fit card fits its content.
  height: 'fit' | 'fill';
}

const levelTokens: Record<ToastLevel, ThemeToken> = {
  error: 'blocked',
  warning: 'working',
  success: 'done',
  info: 'accent',
};

const firstLine = (text: string): string => {
  const breakAt = text.indexOf('\n');

  if (breakAt === -1) {
    return text;
  }

  const line = text.slice(0, breakAt);

  return line.endsWith('\r') ? line.slice(0, -1) : line;
};

const mark = (options: ToastCardOptions): Element => {
  if (options.icon !== null) {
    return iconSlot(pathIcon(options.icon.path, options.icon.tint));
  }

  return iconSlot(indicator(levelTokens[options.level]));
};

const textLine = (role: TextRole, text: string, height: ToastCardOptions['height']): Element => {
  if (height === 'fill') {
    return roleText(role, firstLine(text));
  }

  return withTextRole(div(), role).child(text);
};

const bodyOf = (options: ToastCardOptions): Element | null => {
  if (options.body === null) {
    return null;
  }

  if (typeof options.body !== 'string') {
    return options.body;
  }

  return textLine('detail', options.body, options.height);
};

const contents = (options: ToastCardOptions): Element => {
  const lines: Element[] = [textLine('title', options.title, options.height)];
  const body = bodyOf(options);

  if (body !== null) {
    lines.push(body);
  }

  return v_flex().flex_1().min_w(0).overflow_hidden().children(lines);
};

const row = (options: ToastCardOptions): Element =>
  h_flex()
    .w_full()
    .px(spacing.xlarge)
    .gap(spacing.medium)
    .items_center()
    .child(mark(options))
    .child(contents(options));

const sized = (card: Element, height: ToastCardOptions['height']): Element =>
  height === 'fit'
    ? card.w_full().min_h(toastSize.minHeight).flex_none().py(spacing.large)
    : card.size_full();

export const toastCommandBody = (command: string, actionElement: Element): Element => {
  const commandText = roleText('detail', command).flex_1().tooltip(command);

  return h_flex()
    .flex_1()
    .min_w(0)
    .gap(spacing.medium)
    .items_center()
    .child(commandText)
    .child(actionElement);
};

export const toastCard = (options: ToastCardOptions): Element => {
  const palette = colors();
  const surface = popupSurface(options.id).justify_center().cursor_pointer().child(row(options));
  const card = sized(surface, options.height);

  return withHover(card, false, (element) => element.bg(palette.hover));
};
