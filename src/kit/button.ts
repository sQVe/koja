import { h_flex } from 'gpui-base';
import type { Element } from 'gpui-kit';

import type { HoverOptions } from './hover.ts';
import { withHover } from './hover.ts';
import { icon } from './icon.ts';
import type { IconName } from './iconNames.ts';
import { buttonKeycap } from './keycap.ts';
import type { Color, ThemeToken } from './palette.ts';
import { clearOf } from './palette.ts';
import { controlSize, radius, spacing, textSize } from './size.ts';
import { colors } from './theme.ts';

export type DialogButtonKind = 'solid' | 'danger' | 'outline';

export interface DialogButtonOptions extends HoverOptions {
  label: string;
  kind: DialogButtonKind;
}

export interface IconButtonOptions extends HoverOptions {
  name: IconName;
  size?: 'default' | 'small';
}

export interface ToggleButtonOptions extends HoverOptions {
  label: string | Element;
  active: boolean;
  start?: Element;
  end?: string;
  quiet?: boolean;
}

export interface ActionButtonOptions extends HoverOptions {
  label: string;
  enabled: boolean;
}

export interface IconToggleOptions extends HoverOptions {
  name: IconName;
  label: string;
  active: boolean;
}

export interface ModePillOptions {
  label: string;
  tone: ThemeToken;
}

export const iconButton = (options: IconButtonOptions): Element => {
  const palette = colors();
  const side = options.size === 'small' ? controlSize.smallButton : controlSize.button;

  const button = h_flex()
    .size(side)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(radius.default)
    .text_color(palette.dim)
    .child(icon(options.name, 'small'));

  return withHover(button, options.hovered === true, (element) =>
    element.bg(palette.hover).text_color(palette.foreground),
  );
};

const toggleTextColor = (options: ToggleButtonOptions): Color => {
  const palette = colors();

  if (options.active) {
    return palette.foreground;
  }

  return options.quiet === true ? palette.dim : palette.muted;
};

const withFillRing = (button: Element, fill: Color, hovered: boolean, ring: Color): Element => {
  const ringed = button.border(spacing.hairline).border_color(fill);

  return withHover(ringed, hovered, (element) => element.border_color(ring));
};

export const actionButton = (options: ActionButtonOptions): Element => {
  const palette = colors();

  const button = h_flex()
    .h(controlSize.button)
    .px(spacing.large)
    .flex_none()
    .items_center()
    .rounded(radius.default)
    .text_size(textSize.small)
    .child(options.label);

  if (options.enabled) {
    const enabledButton = button
      .bg(palette.solid)
      .text_color(palette.solid_foreground)
      .cursor_pointer();

    return withFillRing(enabledButton, palette.solid, options.hovered === true, palette.foreground);
  }

  return button
    .bg(palette.raised)
    .text_color(palette.muted)
    .border(spacing.hairline)
    .border_color(palette.raised);
};

const dialogButtonBase = (label: string): Element =>
  h_flex()
    .h(controlSize.dialogButton)
    .px(spacing.large)
    .gap(spacing.medium)
    .flex_none()
    .items_center()
    .rounded(radius.default)
    .text_size(textSize.default)
    .cursor_pointer()
    .child(label);

const filledDialogButton = (label: string, kind: 'solid' | 'danger', hovered: boolean): Element => {
  const palette = colors();
  const fill = kind === 'danger' ? palette.blocked : palette.foreground;
  const ring = kind === 'danger' ? palette.foreground : palette.popover;

  const button = dialogButtonBase(label)
    .bg(fill)
    .text_color(palette.popover)
    .child(buttonKeycap('↵', palette.popover));

  return withFillRing(button, fill, hovered, ring);
};

const outlineDialogButton = (label: string, hovered: boolean): Element => {
  const palette = colors();

  const button = dialogButtonBase(label)
    .border(spacing.hairline)
    .border_color(palette.border)
    .text_color(palette.muted);

  return withHover(button, hovered, (element) => element.bg(palette.hover));
};

export const dialogButton = (options: DialogButtonOptions): Element => {
  const hovered = options.hovered === true;

  if (options.kind === 'outline') {
    return outlineDialogButton(options.label, hovered);
  }

  return filledDialogButton(options.label, options.kind, hovered);
};

export const iconToggle = (options: IconToggleOptions): Element => {
  const palette = colors();

  const button = h_flex()
    .size(controlSize.button)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(radius.default)
    .cursor_pointer()
    // A clear border on every toggle, so the outline a hovered toggle draws never shifts its content.
    .border(spacing.hairline)
    .border_color(clearOf(palette.selected))
    .child(icon(options.name, 'small'))
    .accessibility_label(options.label)
    .tooltip(options.label);

  if (options.active) {
    return button.bg(palette.selected).text_color(palette.foreground);
  }

  button.text_color(palette.muted);

  return withHover(button, options.hovered === true, (element) =>
    element.border_color(palette.selected).text_color(palette.foreground),
  );
};

// The mode pill is a status label, not a control: it names the input mode.
export const modePill = (options: ModePillOptions): Element => {
  const palette = colors();

  return h_flex()
    .h(controlSize.button)
    .px(spacing.small)
    .flex_none()
    .items_center()
    .rounded(radius.default)
    .border(spacing.hairline)
    .border_color(palette.selected)
    .text_size(textSize.small)
    .text_color(palette[options.tone])
    .child(options.label);
};

export const toggleButton = (options: ToggleButtonOptions): Element => {
  const palette = colors();

  const button = h_flex()
    .h(controlSize.button)
    .px(spacing.small)
    .gap(spacing.xsmall)
    .flex_none()
    .items_center()
    .rounded(radius.default)
    .cursor_pointer()
    // A clear border on every toggle, so the outline a hovered toggle draws never shifts its content.
    .border(spacing.hairline)
    .border_color(clearOf(palette.selected))
    .text_size(textSize.small)
    .text_color(toggleTextColor(options));

  if (options.active) {
    button.bg(palette.selected);
  } else {
    withHover(button, options.hovered === true, (element) =>
      element.border_color(palette.selected).text_color(palette.foreground),
    );
  }

  if (options.start !== undefined) {
    button.child(options.start);
  }

  button.child(options.label);

  if (options.end !== undefined) {
    const endSlot = h_flex().text_color(palette.dim).child(options.end);

    button.child(endSlot);
  }

  return button;
};
