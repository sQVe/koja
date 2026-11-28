import type { Context, Element } from 'gpui-kit';

import { markSize, sidebarSize, spacing, stateLine, toggleButton } from '../../kit/index.ts';

// A failed read belongs to the project or the Inbox group above it, so its line starts at that
// header's text and leaves the mark column to the rows.
export type PullErrorStart = 'project' | 'group';

const startOf = (start: PullErrorStart): number =>
  start === 'project'
    ? sidebarSize.rowContentInset + markSize.slot + spacing.small
    : sidebarSize.rowContentInset;

const textOf = (projects: string[] | undefined): string => {
  if (projects === undefined || projects.length === 0) {
    return 'Could not read PRs. Showing the last known facts.';
  }

  return `Could not read PRs for ${projects.join(', ')}. Showing the last known facts.`;
};

export const pullErrorRow = (
  start: PullErrorStart,
  onRetry: (cx: Context) => void,
  projects?: string[],
): Element => {
  const retry = toggleButton({ label: 'Retry', active: false }).on_click((_event, cx) => {
    cx.stop_propagation();
    onRetry(cx);
  });

  return stateLine({
    kind: 'error',
    text: textOf(projects),
    paddingStart: startOf(start),
    action: retry,
    wrap: true,
  });
};
