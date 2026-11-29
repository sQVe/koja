import { h_flex, v_flex } from 'gpui-base';
import type { Color, Element } from 'gpui-kit';

import type { PaneHeaderOptions } from '../../../kit/index.ts';
import {
  colors,
  controlSize,
  icon,
  iconButton,
  iconToggle,
  modePill,
  paneHeader,
  programIcon,
  radius,
  roleText,
  shellSize,
  spacing,
  tab,
} from '../../../kit/index.ts';
import type { MixState } from '../directions/attention/mix.ts';
import { mixCard, paneClearance } from '../directions/attention/mix.ts';
import { contentPane } from '../directions/content/scene.ts';
import { contentViews } from '../directions/content/states.ts';
import { dialogLayer } from '../directions/dialogs/scene.ts';
import { draftItem } from '../directions/draftReview/data.ts';
import { draftReviewPane } from '../directions/draftReview/scene.ts';
import { koja, kojaNormal } from '../directions/koja.ts';
import { commandPalette } from '../directions/overlays/palette.ts';
import { spacePanel } from '../directions/panels/space.ts';
import { spaceStates } from '../directions/panels/spaceData.ts';
import { styled, uiFont } from '../directions/parts.ts';
import { pullViews } from '../directions/pullRequest/data.ts';
import { pullRequestPane } from '../directions/pullRequest/scene.ts';
import { mapSidebar } from '../directions/sidebars/sidebar.ts';
import { ticketAgentWidth, ticketPane } from '../directions/ticket/scene.ts';
import { ticketView } from '../directions/ticket/views.ts';
import type { DirectionTokens } from '../directions/tokens.ts';
import type { FakeTab } from './shellContent.ts';
import { agentPane, fakeTabs, shellPane } from './shellContent.ts';

interface ShellOptions {
  activeTab?: Element;
  spacePanelOpen?: boolean;
  mode?: 'Insert' | 'Normal';
  layout?: { tabBarHeight: number; panePadding: number; paneGap: number; background: Color };
}

const sidebar = (): Element => mapSidebar(koja);

const tabElement = (fakeTab: FakeTab): Element => {
  const palette = colors();
  const bright = fakeTab.active;
  const iconColor = bright ? palette.foreground : palette.dim;
  const tabIcon = programIcon(fakeTab.program, 'small').text_color(iconColor);

  return tab({
    label: fakeTab.label,
    active: fakeTab.active,
    icon: tabIcon,
    status: fakeTab.status,
    close: iconButton({ name: 'x', size: 'small' }),
  });
};

const tabBar = (options: ShellOptions): Element => {
  const tabs = fakeTabs.map((fakeTab) => {
    const active = options.activeTab === undefined && fakeTab.active;

    return tabElement({ ...fakeTab, active });
  });

  if (options.activeTab !== undefined) {
    tabs.push(options.activeTab);
  }

  const spacer = h_flex().flex_1();
  const mode = options.mode ?? 'Normal';
  const modeTone = mode === 'Insert' ? 'ansi2' : 'blocked';

  return h_flex()
    .h(options.layout?.tabBarHeight ?? controlSize.tabBar)
    .flex_none()
    .px(spacing.xsmall)
    .gap(spacing.xxsmall)
    .items_center()
    .children(tabs)
    .child(spacer)
    .child(iconButton({ name: 'plus' }))
    .child(modePill({ label: mode, tone: modeTone }))
    .child(
      iconToggle({ name: 'panel-right', label: 'Space', active: options.spacePanelOpen !== false }),
    );
};

const terminalBody = (lines: string[]): Element =>
  v_flex()
    .flex_1()
    .min_h(0)
    .p(spacing.medium)
    .gap(spacing.xxsmall)
    .font_family('JetBrains Mono')
    .children(lines.map((line) => roleText('detail', line, 'foreground')));

const paneCard = (header: PaneHeaderOptions, lines: string[], grow: number): Element => {
  const palette = colors();
  const borderInk = header.focused ? palette.accent : palette.selected;

  return v_flex()
    .flex_grow(grow)
    .flex_shrink(1)
    .flex_basis(0)
    .min_w(0)
    .h_full()
    .rounded(radius.default)
    .border(spacing.hairline)
    .border_color(borderInk)
    .bg(palette.background)
    .overflow_hidden()
    .child(paneHeader(header))
    .child(terminalBody(lines));
};

const shellPanes = (): Element[] => [
  paneCard(
    {
      ...agentPane,
      focused: true,
      zoomed: false,
      width: shellSize.focusedPaneWidth,
    },
    agentPane.lines,
    shellSize.focusedPaneShare,
  ),
  paneCard(
    {
      ...shellPane,
      focused: false,
      zoomed: false,
      width: shellSize.shellPaneWidth,
    },
    shellPane.lines,
    shellSize.shellPaneShare,
  ),
];

const contentPanes = (): Element[] => [
  paneCard(
    {
      ...agentPane,
      focused: false,
      zoomed: false,
      width: shellSize.shellPaneWidth,
    },
    agentPane.lines,
    1,
  ),
  contentPane(contentViews.pr, koja),
];

const main = (panes: Element[], options: ShellOptions): Element => {
  const body = h_flex()
    .flex_1()
    .min_h(0)
    .gap(options.layout?.paneGap ?? spacing.small)
    .p(options.layout?.panePadding ?? spacing.small)
    .bg(options.layout?.background ?? colors().chrome)
    .children(panes);

  if (options.spacePanelOpen !== false) {
    body.child(spacePanel(spaceStates.base, koja));
  }

  return v_flex().flex_1().h_full().min_w(0).min_h(0).child(tabBar(options)).child(body);
};

const shellWindow = (panes: Element[] = shellPanes(), options: ShellOptions = {}): Element =>
  h_flex().flex_1().min_h(0).bg(colors().chrome).child(sidebar()).child(main(panes, options));

export const shellScene = (): Element =>
  v_flex().relative().flex_1().min_h(0).child(shellWindow()).child(commandPalette(koja));

export const shellAttentionScene = (
  open: boolean,
  tokens: DirectionTokens,
  state: MixState,
): Element => {
  const panes = shellPanes();
  const card = mixCard(open, tokens, state);
  const focusedPane = panes[0];

  if (card !== null && focusedPane !== undefined) {
    const overlay = h_flex()
      .absolute()
      .left(paneClearance)
      .right(paneClearance)
      .bottom(paneClearance)
      .justify_center()
      .child(card.w_full());

    focusedPane.relative().child(overlay);
  }

  return v_flex().relative().flex_1().min_h(0).child(shellWindow(panes));
};

export const shellContentScene = (): Element =>
  v_flex().relative().flex_1().min_h(0).child(shellWindow(contentPanes()));

export const shellPullRequestScene = (): Element => {
  const panes = [
    paneCard(
      {
        ...agentPane,
        focused: false,
        zoomed: false,
        width: shellSize.focusedPaneWidth,
      },
      agentPane.lines,
      1,
    ),
    pullRequestPane(pullViews.blocked, koja),
  ];

  return v_flex()
    .relative()
    .flex_1()
    .min_h(0)
    .child(shellWindow(panes, { spacePanelOpen: false, mode: 'Insert' }));
};

export const shellDraftReviewScene = (): Element => {
  const draftIcon = icon(draftItem.icon, 'small').text_color(colors().foreground);

  const activeTab = tab({
    label: draftItem.tab,
    active: true,
    icon: draftIcon,
    status: null,
    close: iconButton({ name: 'x', size: 'small' }),
  });

  return v_flex()
    .relative()
    .flex_1()
    .min_h(0)
    .child(
      shellWindow([draftReviewPane('comment', koja)], {
        activeTab,
        spacePanelOpen: false,
        mode: 'Insert',
      }),
    );
};

export const shellTicketScene = (): Element => {
  const { item } = ticketView('container');
  const ticketIcon = icon(item.icon, 'small').text_color(colors().foreground);

  const activeTab = tab({
    label: item.tab,
    active: true,
    icon: ticketIcon,
    status: null,
    close: iconButton({ name: 'x', size: 'small' }),
  });

  const agent = paneCard(
    {
      program: agentPane.program,
      name: agentPane.name,
      folder: agentPane.folder,
      status: agentPane.status,
      focused: false,
      zoomed: false,
      width: ticketAgentWidth,
    },
    agentPane.lines,
    1,
  )
    .w(ticketAgentWidth)
    .flex_none();

  const root = v_flex().relative().flex_1().min_h(0).font_family(uiFont);

  return styled(root, koja.text.body, koja.ink.text).child(
    shellWindow([agent, ticketPane('container', koja)], {
      activeTab,
      spacePanelOpen: false,
      mode: 'Insert',
      layout: {
        tabBarHeight: koja.tabs.barHeight,
        panePadding: koja.areas.contentPadding,
        paneGap: koja.areas.contentGap,
        background: koja.areas.frame,
      },
    }),
  );
};

export const shellDialogScene = (): Element =>
  v_flex()
    .relative()
    .flex_1()
    .min_h(0)
    .child(shellWindow())
    .child(dialogLayer('close', kojaNormal));
